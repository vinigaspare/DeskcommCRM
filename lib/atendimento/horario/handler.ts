/**
 * RESPOSTA DE FORA DO HORÁRIO: consumidor de `message.received`.
 *
 * Quem escreve fora do horário de funcionamento da organização, numa conversa que
 * a IA não vai atender, recebe o texto da organização uma vez por período fechado,
 * por contato. O agente de IA tem o aviso dele (`aviso-fora-do-horario.ts`), e os
 * dois nunca saem juntos: a pergunta `iaAtendeAConversa` separa os mundos.
 *
 * ═══ A janela anti-ban NÃO barra esta resposta (decisão do dono do produto) ═══
 *
 * A janela de disparo protege quem não pediu para ser incomodado. Aqui o contato
 * acabou de escrever e o texto é a resposta a ele: vale às 3h da manhã, que é
 * justamente quando faz falta. O que continua valendo é o que protege o NÚMERO:
 * espaçamento e teto diário (`criarPacingDoCanal`, sem janela nenhuma). Vetado pelo
 * ritmo, o evento volta na hora que o ritmo libera, sem gastar tentativa.
 *
 * ═══ O dreno pode rodar dentro do webhook ═══
 *
 * O envio sai por rede de terceiro. Dentro de uma requisição ele se adia, como o
 * aviso ao suporte: um webhook lento vira reentrega, e reentrega acorda tudo de
 * novo. O adiamento vem depois da checagem da config: empresa que não ligou não
 * sente nada, nem o adiamento.
 *
 * ═══ Mensagem velha não ganha resposta ═══
 *
 * O período é medido na hora da MENSAGEM e tem de ser o mesmo na hora do envio. Um
 * dreno parado de madrugada que acorda às 9h, com a empresa aberta, não manda
 * "estamos fechados" para ninguém.
 */
import { ApiError } from "@/lib/api/types";
import type { EventHandler, EventRow, HandlerResult } from "@/lib/event-log/dispatcher";
import { logger } from "@/lib/logger";
import { fusoValido } from "@/lib/tempo/fusos";

import { depsDeProducao, type DepsDaResposta } from "../resposta-automatica/deps";
import {
  idDaRespostaAutomatica,
  lerFatosDaEntrada,
  respostaJaExiste,
} from "../resposta-automatica/fatos";
import { vetoDaRespostaAutomatica } from "../resposta-automatica/guardas";
import { lerConfigForaDoHorario } from "./config";
import { periodoFechado } from "./regra";

export const FORA_DO_HORARIO_HANDLER_KEY = "atendimento-fora-do-horario.v1";

/** Marca em `messages.metadata`: é por ela que se reconhece esta mensagem depois. */
export const MARCA_DA_RESPOSTA = "resposta_fora_do_horario";

/** Quanto adiar quando o dreno está dentro de uma requisição. O worker pega em segundos. */
const ADIAMENTO_DENTRO_DO_WEBHOOK_MS = 15_000;

/** O eixo é o CONTATO: quem escreve por dois números no mesmo período recebe uma vez. */
export function chaveDaResposta(contactId: string, periodo: string): string {
  return `fora-do-horario:${contactId}:${periodo}`;
}

type Desfecho = Omit<HandlerResult, "consumer_key">;

export async function aplicarRespostaForaDoHorario(
  deps: DepsDaResposta,
  row: Pick<EventRow, "organization_id" | "payload">,
): Promise<Desfecho> {
  const org = row.organization_id;
  const messageId = typeof row.payload.message_id === "string" ? row.payload.message_id : null;
  if (!messageId) return { status: "skipped", detail: "evento_sem_mensagem" };

  const { data: organizacao, error } = await deps.admin
    .from("organizations")
    .select("settings, timezone")
    .eq("id", org)
    .maybeSingle();
  if (error) throw new Error(`fora do horario: leitura da organizacao: ${error.message}`);
  const dados = organizacao as {
    settings?: Record<string, unknown> | null;
    timezone?: string | null;
  } | null;
  const settings = dados?.settings ?? null;
  const config = lerConfigForaDoHorario(settings);
  // O caminho de toda empresa que não ligou: uma leitura por chave e mais nada. Sem
  // `detail`, de propósito: o dreno grava o `detail` do `skipped` em `last_error`.
  if (!config.ativo) return { status: "skipped" };

  const fuso = dados?.timezone ?? "";
  if (!fusoValido(fuso)) return { status: "skipped", detail: "fuso_invalido" };
  const agora = deps.agora();
  const periodoAgora = periodoFechado(config.dias, fuso, agora);
  if (periodoAgora === null) return { status: "skipped", detail: "dentro_do_horario" };

  if (deps.origemDoDreno() === "request") {
    return {
      status: "retry",
      retry_at: new Date(agora.getTime() + ADIAMENTO_DENTRO_DO_WEBHOOK_MS).toISOString(),
      detail: "adiado: dreno dentro do webhook",
    };
  }

  const fatos = await lerFatosDaEntrada(deps.admin, {
    organizationId: org,
    messageId,
    settings,
    haAgente: (canal) => deps.haAgenteNoNumero(org, canal),
  });
  if (!fatos) return { status: "skipped", detail: "mensagem_inexistente" };

  if (periodoFechado(config.dias, fuso, fatos.mensagem.sentAt) !== periodoAgora) {
    return { status: "skipped", detail: "periodo_encerrou" };
  }
  const veto = vetoDaRespostaAutomatica(fatos);
  if (veto) return { status: "skipped", detail: veto };

  const chave = chaveDaResposta(fatos.mensagem.contactId, periodoAgora);
  if (await respostaJaExiste(deps.admin, org, idDaRespostaAutomatica(chave))) {
    return { status: "skipped", detail: "ja_respondido_no_periodo" };
  }

  const canal = fatos.mensagem.channelSessionId;
  const ritmo = await deps.pacing.decide(org, canal, agora);
  if (!ritmo.liberado) {
    // Teto do dia libera à meia-noite local, quase sempre ainda no mesmo período.
    // Se a empresa abrir antes, a régua do período acima encerra sem mandar.
    return {
      status: "retry",
      retry_at: ritmo.liberaEm.toISOString(),
      detail: `ritmo: ${ritmo.motivo}`,
    };
  }

  try {
    const enviada = await deps.envia(deps.admin, {
      organizationId: org,
      conversationId: fatos.mensagem.conversationId,
      chave,
      atorId: FORA_DO_HORARIO_HANDLER_KEY,
      corpo: config.texto,
      marca: { [MARCA_DA_RESPOSTA]: true, periodo_fechado: periodoAgora },
    });
    // Retida porque o canal está fora do ar. O vigia do canal reenvia automação presa
    // em `queued` quando a sessão volta, e "estamos fechados" chegaria com a empresa
    // já aberta. O contato segue na fila do atendimento e a chave não reenvia.
    if (enviada.status === "queued" && enviada.metadata?.queued_reason) {
      const { error } = await deps.admin
        .from("messages")
        .update({
          status: "failed",
          error_code: "resposta_fora_do_horario_retirada",
          error_message: "O canal estava fora do ar e a resposta não chegou a sair.",
        })
        .eq("organization_id", org)
        .eq("id", enviada.id)
        .eq("status", "queued");
      if (error) throw new Error(error.message);
      return { status: "skipped", detail: "canal_fora_do_ar" };
    }
    if (["sent", "delivered", "read"].includes(enviada.status)) {
      await deps.pacing.registraEnvio(org, canal, agora);
    }
    logger.info("[fora-do-horario] resposta registrada", {
      organization_id: org,
      conversation_id: fatos.mensagem.conversationId,
      status: enviada.status,
    });
    return { status: "ok", detail: `mensagem ${enviada.status}` };
  } catch (err) {
    // Recusa de regra não melhora com nova tentativa; defeito de sistema sim, e a
    // próxima tentativa encontra a mesma chave.
    if (err instanceof ApiError && err.status < 500) {
      logger.warn("[fora-do-horario] envio recusado", {
        organization_id: org,
        conversation_id: fatos.mensagem.conversationId,
        status: err.status,
      });
      return { status: "skipped", detail: `recusado: ${err.status}` };
    }
    throw err;
  }
}

export const foraDoHorarioHandler: EventHandler = {
  key: FORA_DO_HORARIO_HANDLER_KEY,
  // Sai para fora: organização parada não manda mensagem.
  naOrgParada: "pula",
  events: ["message.received"],
  async handle(row): Promise<HandlerResult> {
    try {
      const desfecho = await aplicarRespostaForaDoHorario(await depsDeProducao(), row);
      return { consumer_key: FORA_DO_HORARIO_HANDLER_KEY, ...desfecho };
    } catch (err) {
      return {
        consumer_key: FORA_DO_HORARIO_HANDLER_KEY,
        status: "error",
        detail: err instanceof Error ? err.message.slice(0, 200) : String(err),
      };
    }
  },
};
