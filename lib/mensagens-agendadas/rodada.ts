/**
 * NAUTILUS: A RODADA DA MENSAGEM AGENDADA — chamada 1×/min por `cron/scheduled-messages`.
 *
 * Pega as mensagens vencidas, trava cada uma (`pending → sending`, condicional no
 * banco: duas rodadas nunca enviam a mesma), confere se ainda devem sair e envia
 * pelo `sendMessageHandler`, a MESMA porta da resposta manual do Inbox. O envio
 * sai em nome de quem agendou (`actor.type = user`), então conta como resposta
 * humana para tudo o que já trata resposta humana: o silêncio curto da IA, a
 * Fila, o "enviado por".
 *
 * O `message_id` da linha é o `internalMessageId` do envio. Se a rodada cair
 * depois de enviar e antes de marcar `sent`, a próxima encontra a linha presa em
 * `sending`, tenta de novo e o handler relê a mensagem existente em vez de mandar
 * outra (`23505` reconciliado no `_handler.ts`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { ApiError } from "@/lib/api/types";
import { logger } from "@/lib/logger";
import { idsDeOrgsParadas, OrgNaoOperanteError } from "@/lib/organizacao/operante";

import { decidirNoDisparo, PRESA_EM_ENVIO_MS, proximaDaSerie } from "./regras";

const PAPEIS_QUE_ENVIAM = new Set(["agent", "manager", "admin"]);

interface Agendada {
  id: string;
  organization_id: string;
  conversation_id: string;
  body: string;
  cancel_if_replied: boolean;
  created_by: string;
  message_id: string;
  created_at: string;
  contact_id: string;
  send_at: string;
  repeticao: string | null;
  serie_id: string | null;
}

const COLUNAS =
  "id, organization_id, conversation_id, body, cancel_if_replied, created_by, message_id, created_at, " +
  "contact_id, send_at, repeticao, serie_id";

export interface ResultadoDaRodada {
  enviadas: number;
  canceladas: number;
  falhas: number;
  erros: string[];
}

export async function rodarMensagensAgendadas(
  admin: SupabaseClient,
  opts: { agora?: Date; limite?: number } = {},
): Promise<ResultadoDaRodada> {
  const agora = opts.agora ?? new Date();
  const limite = opts.limite ?? 20;
  const r: ResultadoDaRodada = { enviadas: 0, canceladas: 0, falhas: 0, erros: [] };

  const presaDesde = new Date(agora.getTime() - PRESA_EM_ENVIO_MS).toISOString();
  // A VEZ DE CADA EMPRESA: o lote vem do banco na ordem "a primeira vencida de
  // cada empresa, depois a segunda...", e dentro da mesma empresa pela hora,
  // como sempre (`fn_lote_justo_de_agendadas`, migration 9969). Pela hora só, uma
  // empresa com muitas vencidas tomava as 20 vagas da rodada e as outras
  // esperavam atrás dela.
  const { data: vez, error: erroDaVez } = await admin.rpc("fn_lote_justo_de_agendadas", {
    p_agora: agora.toISOString(),
    p_presa_desde: presaDesde,
    p_limite: limite,
  });
  if (erroDaVez) {
    r.erros.push(`leitura:${erroDaVez.message.slice(0, 120)}`);
    return r;
  }
  const ordem = ((vez ?? []) as Array<{ id: string }>).map((v) => v.id);
  if (ordem.length === 0) return r;
  const { data, error } = await admin
    .from("scheduled_messages")
    .select(`${COLUNAS}, status, sending_at`)
    .in("id", ordem);
  if (error) {
    r.erros.push(`leitura:${error.message.slice(0, 120)}`);
    return r;
  }

  const posicao = new Map(ordem.map((id, i) => [id, i]));
  const linhas = ((data ?? []) as Array<Agendada & { status: string; sending_at: string | null }>).sort(
    (a, b) => (posicao.get(a.id) ?? 0) - (posicao.get(b.id) ?? 0),
  );
  // Empresa parada (suspensa, redigida, arquivada) não envia. A mensagem vencida
  // dela vira `failed` com o motivo, e não fica esperando: reativar a empresa não
  // pode soltar de uma vez tudo o que venceu parado (reativação é sem rajada).
  const paradas = linhas.length > 0 ? new Set(await idsDeOrgsParadas(admin)) : new Set<string>();

  for (const linha of linhas) {
    const travada = await travar(admin, linha, agora);
    if (!travada) continue;
    try {
      const desfecho = paradas.has(linha.organization_id)
        ? await encerrarPorOrgParada(admin, linha)
        : await despachar(admin, linha, agora);
      // A semanal segue depois de sair, e também quando o cliente respondeu
      // (a desta semana perdeu o sentido, a da próxima não). Falha, falta de
      // acesso e empresa parada encerram a série.
      if (linha.repeticao === "semanal" && (desfecho === "enviada" || desfecho === "cliente_respondeu")) {
        await agendarProximaDaSerie(admin, linha, agora);
      }
      if (desfecho === "enviada") r.enviadas++;
      else if (desfecho === "cancelada" || desfecho === "cliente_respondeu") r.canceladas++;
      else r.falhas++;
    } catch (err) {
      // Erro de infraestrutura (banco fora, por exemplo): na primeira vez a
      // linha fica em `sending` e volta sozinha depois de PRESA_EM_ENVIO_MS. Na
      // segunda, vira `failed`: erro que se repete não é passageiro, e a linha
      // não pode ficar voltando para sempre.
      const msg = err instanceof Error ? err.message : String(err);
      if (linha.status === "sending") {
        await admin
          .from("scheduled_messages")
          .update({ status: "failed", error_message: msg.slice(0, 300) })
          .eq("organization_id", linha.organization_id)
          .eq("id", linha.id)
          .eq("status", "sending");
        r.falhas++;
      }
      r.erros.push(`${linha.id}:${msg.slice(0, 120)}`);
      logger.warn("[scheduled-messages] envio interrompido", { scheduled_message_id: linha.id, error: msg.slice(0, 200) });
    }
  }
  return r;
}

/**
 * A próxima ocorrência da série semanal. O índice único `(serie_id, send_at)`
 * segura a rodada repetida: a segunda tentativa de criar a mesma cai no 23505 e
 * é ignorada. Falhar aqui não desfaz o envio que já aconteceu; a série para e o
 * motivo vai para o log.
 */
async function agendarProximaDaSerie(admin: SupabaseClient, linha: Agendada, agora: Date): Promise<void> {
  const { error } = await admin.from("scheduled_messages").insert({
    organization_id: linha.organization_id,
    conversation_id: linha.conversation_id,
    contact_id: linha.contact_id,
    body: linha.body,
    send_at: proximaDaSerie(linha.send_at, agora).toISOString(),
    cancel_if_replied: linha.cancel_if_replied,
    created_by: linha.created_by,
    repeticao: linha.repeticao,
    serie_id: linha.serie_id ?? linha.id,
  });
  if (error && error.code !== "23505") {
    logger.warn("[scheduled-messages] a próxima da série não foi criada", {
      scheduled_message_id: linha.id,
      error: error.message.slice(0, 200),
    });
  }
}

async function encerrarPorOrgParada(admin: SupabaseClient, linha: Agendada): Promise<"falhou"> {
  await admin
    .from("scheduled_messages")
    .update({ status: "failed", error_message: new OrgNaoOperanteError(linha.organization_id).message })
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.id)
    .eq("status", "sending");
  return "falhou";
}

/** `pending → sending` (ou a presa em `sending` de novo), condicional no banco. */
async function travar(
  admin: SupabaseClient,
  linha: Agendada & { status: string; sending_at: string | null },
  agora: Date,
): Promise<boolean> {
  let q = admin
    .from("scheduled_messages")
    .update({ status: "sending", sending_at: agora.toISOString() })
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.id)
    .eq("status", linha.status);
  q = linha.sending_at === null ? q.is("sending_at", null) : q.eq("sending_at", linha.sending_at);
  const { data } = await q.select("id").maybeSingle();
  return data !== null;
}

async function despachar(
  admin: SupabaseClient,
  linha: Agendada,
  agora: Date,
): Promise<"enviada" | "cancelada" | "cliente_respondeu" | "falhou"> {
  const encerrar = (campos: Record<string, unknown>) =>
    admin
      .from("scheduled_messages")
      .update(campos)
      .eq("organization_id", linha.organization_id)
      .eq("id", linha.id)
      .eq("status", "sending");

  // Quem agendou ainda atende nesta empresa? Sem isso, a mensagem sairia em
  // nome de alguém que já foi desligado.
  const { data: vinculo } = await admin
    .from("user_organizations")
    .select("role")
    .eq("organization_id", linha.organization_id)
    .eq("user_id", linha.created_by)
    .is("revoked_at", null)
    .maybeSingle();
  if (!vinculo || !PAPEIS_QUE_ENVIAM.has((vinculo as { role: string }).role)) {
    await encerrar({ status: "cancelled", cancelled_at: agora.toISOString(), cancel_reason: "sem_acesso" });
    return "cancelada";
  }

  const { data: conversa } = await admin
    .from("conversations")
    .select("last_inbound_at")
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.conversation_id)
    .maybeSingle();
  const decisao = decidirNoDisparo({
    cancelIfReplied: linha.cancel_if_replied,
    criadaEm: linha.created_at,
    ultimaDoCliente: (conversa as { last_inbound_at: string | null } | null)?.last_inbound_at ?? null,
  });
  if (decisao === "cliente_respondeu") {
    await encerrar({ status: "cancelled", cancelled_at: agora.toISOString(), cancel_reason: "cliente_respondeu" });
    return "cliente_respondeu";
  }

  try {
    const mensagem = await sendMessageHandler(
      admin,
      {
        organization_id: linha.organization_id,
        actor: { type: "user", id: linha.created_by },
        requestId: `scheduled:${linha.id}`,
        internalMessageId: linha.message_id,
      } as Parameters<typeof sendMessageHandler>[1],
      {
        conversation_id: linha.conversation_id,
        type: "text",
        body: linha.body,
        metadata: {
          source: "scheduled_message",
          scheduled_message_id: linha.id,
          idempotency_key: `scheduled:${linha.id}`,
        },
      } as Parameters<typeof sendMessageHandler>[2],
    );
    // O handler marca `failed` e devolve normalmente: o desfecho vem do estado
    // da mensagem, nunca da ausência de exceção.
    if (mensagem.status === "failed") {
      await encerrar({
        status: "failed",
        error_message: (mensagem.error_message ?? "O canal recusou o envio").slice(0, 300),
      });
      return "falhou";
    }
    await encerrar({ status: "sent", sent_at: agora.toISOString(), error_message: null });
    return "enviada";
  } catch (err) {
    // Recusa de regra (contato bloqueou, janela de 24h fechada no oficial,
    // empresa parada): não adianta tentar de novo, e o atendente precisa ver o
    // motivo na conversa.
    if (err instanceof ApiError) {
      await encerrar({ status: "failed", error_message: err.message.slice(0, 300) });
      return "falhou";
    }
    throw err;
  }
}
