/**
 * NAUTILUS: A PESQUISA DE SATISFAÇÃO — a pergunta ao encerrar e o agradecimento.
 *
 * A PERGUNTA sai da rota de encerramento (`conversations/[id]/close`), em nome de
 * quem encerrou, pelo mesmo `sendMessageHandler` da resposta manual. Mandar
 * mensagem não muda o status da conversa: ela continua encerrada.
 *
 * A RESPOSTA não passa por aqui: o gatilho `trg_csat_resposta_antes_de_entrar`
 * (migration 9901) reconhece a nota antes de a mensagem entrar, grava a nota e
 * impede a reabertura. Aqui só se descobre, depois, que a mensagem era a nota
 * (`answer_message_id`), para `pos-entrada` não acordar a IA, e se agradece.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { ApiError } from "@/lib/api/types";
import { logger } from "@/lib/logger";

import { configCsat } from "./config";

/** Quem já recebeu a pergunta neste prazo não recebe de novo (vários encerramentos no mesmo dia). */
const UMA_PESQUISA_POR_CONTATO_MS = 24 * 60 * 60 * 1000;

export type DesfechoDaPesquisa =
  | "enviada"
  | "desligada"
  | "grupo"
  | "ja_perguntado"
  | "falhou";

export async function enviarPesquisaAoEncerrar(
  admin: SupabaseClient,
  input: {
    organizationId: string;
    conversationId: string;
    /** Quem encerrou: a pergunta sai em nome dele. */
    closedBy: string;
    /** O dono da conversa antes de encerrar: é quem a nota avalia. */
    attendantUserId: string | null;
  },
): Promise<DesfechoDaPesquisa> {
  const { data: org } = await admin
    .from("organizations")
    .select("settings")
    .eq("id", input.organizationId)
    .maybeSingle();
  const config = configCsat((org as { settings?: Record<string, unknown> } | null)?.settings ?? null);
  if (!config.ativo) return "desligada";

  const { data: conversa } = await admin
    .from("conversations")
    .select("id, contact_id, service_revision, is_group, group_chat_id")
    .eq("organization_id", input.organizationId)
    .eq("id", input.conversationId)
    .maybeSingle();
  const c = conversa as {
    id: string;
    contact_id: string;
    service_revision: number;
    is_group: boolean;
    group_chat_id: string | null;
  } | null;
  if (!c) return "falhou";
  if (c.is_group || (c.group_chat_id ?? "").endsWith("@g.us")) return "grupo";

  const desde = new Date(Date.now() - UMA_PESQUISA_POR_CONTATO_MS).toISOString();
  const { data: recente } = await admin
    .from("csat_surveys")
    .select("id")
    .eq("organization_id", input.organizationId)
    .eq("contact_id", c.contact_id)
    .gt("sent_at", desde)
    .limit(1)
    .maybeSingle();
  if (recente) return "ja_perguntado";

  const { data: pesquisa, error } = await admin
    .from("csat_surveys")
    .insert({
      organization_id: input.organizationId,
      conversation_id: c.id,
      contact_id: c.contact_id,
      service_revision: c.service_revision,
      attendant_user_id: input.attendantUserId,
      closed_by: input.closedBy,
    })
    .select("id, question_message_id")
    .single();
  // 23505: este episódio já tem pesquisa (encerramento repetido).
  if (error?.code === "23505") return "ja_perguntado";
  if (error || !pesquisa) return "falhou";
  const p = pesquisa as { id: string; question_message_id: string };

  const falhou = async (motivo: string) => {
    await admin
      .from("csat_surveys")
      .update({ status: "failed", error_message: motivo.slice(0, 300) })
      .eq("organization_id", input.organizationId)
      .eq("id", p.id);
    return "falhou" as const;
  };

  try {
    const mensagem = await sendMessageHandler(
      admin,
      {
        organization_id: input.organizationId,
        actor: { type: "user", id: input.closedBy },
        requestId: `csat:${p.id}`,
        internalMessageId: p.question_message_id,
      } as Parameters<typeof sendMessageHandler>[1],
      {
        conversation_id: c.id,
        type: "text",
        body: config.pergunta,
        metadata: { source: "csat", csat_survey_id: p.id, idempotency_key: `csat:${p.id}` },
      } as Parameters<typeof sendMessageHandler>[2],
    );
    if (mensagem.status === "failed") return falhou(mensagem.error_message ?? "O canal recusou o envio");
    return "enviada";
  } catch (err) {
    // Recusa de regra (contato bloqueou, janela de 24h fechada no oficial,
    // empresa parada) vira o motivo na linha; o encerramento já aconteceu.
    if (err instanceof ApiError) return falhou(err.message);
    await falhou(err instanceof Error ? err.message : String(err));
    throw err;
  }
}

/**
 * A mensagem que acabou de entrar é a nota de uma pesquisa? Se for, agradece e
 * devolve `true`: quem chama pula o resto dos efeitos de entrada (demanda,
 * campanha, follow-up e o despacho da IA), porque a nota não é conversa nova.
 */
export async function respostaDePesquisa(
  admin: SupabaseClient,
  entrada: { organizationId: string; conversationId: string; messageId: string | null },
): Promise<boolean> {
  if (!entrada.messageId) return false;
  // Falha para dentro: se a leitura falhar, a mensagem segue o caminho de
  // sempre. A ingestão nunca pode quebrar por causa de um passo de efeito.
  type Nota = { id: string; closed_by: string | null; attendant_user_id: string | null };
  const p: Nota | null = await (async () => {
    try {
      const { data } = await admin
        .from("csat_surveys")
        .select("id, closed_by, attendant_user_id")
        .eq("organization_id", entrada.organizationId)
        .eq("answer_message_id", entrada.messageId)
        .maybeSingle();
      return (data as Nota | null) ?? null;
    } catch (err) {
      logger.warn("[csat] leitura da nota falhou, a mensagem segue normal", {
        error: (err instanceof Error ? err.message : String(err)).slice(0, 160),
      });
      return null;
    }
  })();
  if (!p) return false;

  const quemAgradece = p.closed_by ?? p.attendant_user_id;
  if (!quemAgradece) return true;
  try {
    const { data: org } = await admin
      .from("organizations")
      .select("settings")
      .eq("id", entrada.organizationId)
      .maybeSingle();
    const config = configCsat((org as { settings?: Record<string, unknown> } | null)?.settings ?? null);
    await sendMessageHandler(
      admin,
      {
        organization_id: entrada.organizationId,
        actor: { type: "user", id: quemAgradece },
        requestId: `csat-obrigado:${p.id}`,
      } as Parameters<typeof sendMessageHandler>[1],
      {
        conversation_id: entrada.conversationId,
        type: "text",
        body: config.agradecimento,
        metadata: { source: "csat", csat_survey_id: p.id, idempotency_key: `csat-obrigado:${p.id}` },
      } as Parameters<typeof sendMessageHandler>[2],
    );
  } catch (err) {
    // A nota já está gravada; o agradecimento é cortesia e nunca derruba a entrada.
    logger.warn("[csat] agradecimento não saiu", {
      csat_survey_id: p.id,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 160),
    });
  }
  return true;
}
