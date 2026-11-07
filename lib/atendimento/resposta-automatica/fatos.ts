/**
 * Os fatos de uma mensagem recebida, lidos do banco, e o envio da resposta.
 *
 * Toda leitura filtra `organization_id` à mão: o client é o de service role, que
 * ignora RLS, e a organização vem da linha do `event_log`, nunca do payload.
 */
import { createHash } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { decidirPreGoLiveDoCanalViaSupabase } from "@/lib/ai/elegibilidade/consulta-pre-go-live";
import { canalDesativado } from "@/lib/channels/desativado";
import { phoneLookupVariants } from "@/lib/channels/phone-variants";
import { ehContatoDoNumeroInterno } from "@/lib/escalacao/numero-interno-de-aviso";

import type { FatosDaEntrada } from "./guardas";

type Admin = SupabaseClient;

/** Telefone do contato igual ao de uma conexão ATIVA da organização: robô com robô. */
async function ehNumeroDaOrganizacao(
  admin: Admin,
  organizationId: string,
  telefone: string | null,
): Promise<boolean> {
  if (!telefone) return false;
  const variantes = phoneLookupVariants(telefone)
    .map((v) => v.replace(/\D/g, ""))
    .filter((v) => v !== "");
  if (variantes.length === 0) return false;
  const { data, error } = await admin
    .from("channel_sessions")
    .select("phone_number, archived_at")
    .eq("organization_id", organizationId)
    .is("archived_at", null);
  if (error) throw new Error(`numero da organizacao: ${error.message}`);
  return ((data ?? []) as Array<{ phone_number: string | null }>).some(
    (s) => s.phone_number !== null && variantes.includes(s.phone_number.replace(/\D/g, "")),
  );
}

/**
 * `null` quando a mensagem, a conversa, o contato ou o canal não existem mais.
 * Erro de banco LANÇA: sem saber se o contato pediu para sair, não se envia.
 *
 * `haAgente` é injetado porque a pergunta usa o pool `pg` da organização
 * (`haQuemAtendaASessao`), e o resto do arquivo fala Supabase.
 */
export async function lerFatosDaEntrada(
  admin: Admin,
  entrada: {
    organizationId: string;
    messageId: string;
    settings: Record<string, unknown> | null;
    haAgente: (channelSessionId: string) => Promise<boolean>;
  },
): Promise<FatosDaEntrada | null> {
  const org = entrada.organizationId;
  const lerUm = async (tabela: string, colunas: string, id: string) => {
    const { data, error } = await admin
      .from(tabela)
      .select(colunas)
      .eq("organization_id", org)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`fatos da entrada (${tabela}): ${error.message}`);
    return data as unknown as Record<string, unknown> | null;
  };

  const m = await lerUm(
    "messages",
    "id, direction, type, body, sent_at, created_at, conversation_id, contact_id, channel_session_id, service_revision",
    entrada.messageId,
  );
  if (!m || !m.conversation_id || !m.contact_id || !m.channel_session_id) return null;
  const conversationId = m.conversation_id as string;
  const contactId = m.contact_id as string;
  const channelSessionId = m.channel_session_id as string;

  const c = await lerUm(
    "conversations",
    "id, is_group, group_chat_id, status, assigned_to_user_id, assignee_kind, service_revision, service_closed_at",
    conversationId,
  );
  const contato = await lerUm(
    "contacts",
    "id, phone_number, is_blocked, is_anonymized, is_personal, force_human, ai_opt_out",
    contactId,
  );
  const canal = await lerUm("channel_sessions", "id, metadata, archived_at", channelSessionId);
  if (!c || !contato || !canal) return null;

  const { data: nota, error: erroDaNota } = await admin
    .from("csat_surveys")
    .select("id")
    .eq("organization_id", org)
    .eq("answer_message_id", entrada.messageId)
    .limit(1);
  if (erroDaNota) throw new Error(`fatos da entrada (csat_surveys): ${erroDaNota.message}`);

  const telefone = (contato.phone_number as string | null) ?? null;
  const preGoLive = await decidirPreGoLiveDoCanalViaSupabase(admin, {
    organizationId: org,
    channelSessionId,
    contactPhoneNumber: telefone ?? "",
    contactId,
  });

  return {
    mensagem: {
      id: entrada.messageId,
      direction: m.direction as string,
      type: (m.type as string | null) ?? null,
      body: (m.body as string | null) ?? null,
      sentAt: new Date(m.sent_at as string),
      criadaEm: new Date(m.created_at as string),
      conversationId,
      contactId,
      channelSessionId,
      serviceRevision: (m.service_revision as number | null) ?? null,
    },
    conversa: {
      isGrupo: c.is_group === true || String(c.group_chat_id ?? "").endsWith("@g.us"),
      status: c.status as string,
      donoUserId: (c.assigned_to_user_id as string | null) ?? null,
      assigneeKind: (c.assignee_kind as string | null) ?? null,
      serviceRevision: Number(c.service_revision ?? 0),
      encerradaEm: c.service_closed_at ? new Date(c.service_closed_at as string) : null,
    },
    contato: {
      bloqueado: contato.is_blocked === true,
      anonimizado: contato.is_anonymized === true,
      pessoal: contato.is_personal === true,
      forceHuman: contato.force_human === true,
      aiOptOut: contato.ai_opt_out === true,
    },
    notaDePesquisa: ((nota ?? []) as unknown[]).length > 0,
    numeroInterno:
      (await ehContatoDoNumeroInterno(admin, org, contactId)) ||
      (await ehNumeroDaOrganizacao(admin, org, telefone)),
    canalForaDoAr: canalDesativado(canal.metadata) || canal.archived_at != null,
    bloqueadoPeloModoDeTeste: !preGoLive.permite,
    haAgenteNoNumero: await entrada.haAgente(channelSessionId),
    agenteExterno: entrada.settings?.ai_dispatch_mode === "external",
  };
}

/**
 * O id da linha em `messages`, derivado da chave de idempotência.
 *
 * É a PK que garante "uma vez": duas rodadas concorrentes tentam gravar o MESMO id,
 * e com `naoCobreAEspera` o `sendMessageHandler` devolve a linha de quem chegou
 * primeiro sem chamar o provedor, inclusive com ela ainda em `queued`. `send_ledger`
 * faria o mesmo, mas exige uma linha em `job_queue`, e aqui não há job.
 */
export function idDaRespostaAutomatica(chave: string): string {
  const h = createHash("sha256").update(chave).digest("hex");
  const variante = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variante}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** A linha já existe? Pela PK, sem depender de `metadata->>'idempotency_key'`, que não tem índice. */
export async function respostaJaExiste(
  admin: Admin,
  organizationId: string,
  id: string,
): Promise<boolean> {
  const { data, error } = await admin
    .from("messages")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`resposta ja existe: ${error.message}`);
  return data != null;
}

export interface RespostaEnviada {
  id: string;
  status: string;
  /** `queued_reason` mora aqui: a mensagem ficou retida, o canal não a recebeu. */
  metadata?: Record<string, unknown> | null;
}

export interface EnvioDaResposta {
  organizationId: string;
  conversationId: string;
  chave: string;
  atorId: string;
  corpo: string;
  marca: Record<string, unknown>;
}

/** Envio pela porta de sempre, sem cobrir a espera: ninguém atendeu o cliente ainda. */
export async function enviarRespostaAutomatica(
  admin: Admin,
  entrada: EnvioDaResposta,
): Promise<RespostaEnviada> {
  // Import tardio: o topo deste arquivo é carregado com os handlers registrados,
  // e o handler de envio arrasta os adapters de todos os canais e valida ambiente.
  const { sendMessageHandler } = await import("@/app/api/v1/messages/_handler");
  return sendMessageHandler(
    admin,
    {
      organization_id: entrada.organizationId,
      actor: { type: "webhook_source", id: entrada.atorId },
      requestId: entrada.chave,
      internalMessageId: idDaRespostaAutomatica(entrada.chave),
      naoCobreAEspera: true,
    },
    {
      conversation_id: entrada.conversationId,
      type: "text",
      body: entrada.corpo,
      metadata: { idempotency_key: entrada.chave, ...entrada.marca },
    } as Parameters<typeof sendMessageHandler>[2],
  );
}
