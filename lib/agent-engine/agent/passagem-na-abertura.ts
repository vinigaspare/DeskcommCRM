/**
 * PASSAGEM NO COMEÇO DO HORÁRIO DA EQUIPE.
 *
 * O par da janela no modo `fora` (`janela-de-atendimento.ts`). O agente atende
 * à noite, no fim de semana e no feriado; quando a equipe chega, a conversa que
 * ficou sem desfecho com ele passa para ela. É a "Catarina K · passagem das 8h"
 * e a "D · sem resposta" do Abil num lugar só: quem não respondeu à abertura,
 * quem parou no meio e quem conversou sem fechar vão para a equipe no primeiro
 * minuto do horário dela, e não ficam com a IA durante o dia.
 *
 * Quem entra na varredura, por agente com a passagem LIGADA
 * (`trigger_config.filters.business_hours.passagem_na_abertura.ligada`) e com
 * versão publicada, ativo, sem pausa:
 *
 *   - o intervalo da equipe está ABERTO agora (fora dele não há a quem passar);
 *   - o contato tem negócio ABERTO num funil do agente (`pipeline_ids`) numa
 *     etapa que NÃO é de desfecho (`etapas_que_ficam`: reunião marcada,
 *     nutrição — a conversa que fechou fica com a IA);
 *   - o contato não está com humano (`force_human`) e a conversa do número do
 *     agente está `ai_handling` ou `open`, sem dono e não é de grupo.
 *
 * A passagem é a MESMA de sempre (`performHumanHandoff`), com o motivo
 * `horario_da_equipe`, sem aviso ao lead. Ela leva à dona do card ou ao rodízio
 * do setor (`atribuicao-na-passagem.ts`). Idempotente: o `force_human` tira o
 * contato da próxima varredura.
 */
import type pg from "pg";

import { montarBriefingDaPassagem } from "@/lib/escalacao/briefing-da-passagem";

import type { Logger } from "../obs/logger";
import { performHumanHandoff } from "./human-handoff";
import {
  HANDOFF_REASON_HORARIO_DA_EQUIPE,
  TITULO_DO_HANDOFF_POR_HORARIO_DA_EQUIPE,
  latestCheckpoint,
} from "./inbound-turn";
import { intervaloAberto, lerJanelaDeAtendimento } from "./janela-de-atendimento";

/** Teto de conversas passadas por agente numa rodada; o resto vai na próxima. */
export const LIMITE_POR_AGENTE = 200;

export interface ConfigDaPassagemNaAbertura {
  ligada: boolean;
  etapasQueFicam: string[];
}

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lê do jsonb livre. Nunca lança: shape torto = desligada. */
export function lerPassagemNaAbertura(triggerConfig: unknown): ConfigDaPassagemNaAbertura {
  const bh = (triggerConfig as { filters?: { business_hours?: unknown } } | null | undefined)
    ?.filters?.business_hours as { passagem_na_abertura?: unknown } | null | undefined;
  const p = bh?.passagem_na_abertura as
    { ligada?: unknown; etapas_que_ficam?: unknown } | undefined;
  if (typeof p !== "object" || p === null || p.ligada !== true)
    return { ligada: false, etapasQueFicam: [] };
  const etapas = Array.isArray(p.etapas_que_ficam)
    ? p.etapas_que_ficam.filter((e): e is string => typeof e === "string" && UUID_RX.test(e))
    : [];
  return { ligada: true, etapasQueFicam: [...new Set(etapas)] };
}

export interface ResultadoDaPassagemNaAbertura {
  agentes: number;
  passadas: number;
  falhas: number;
}

interface AgenteDaVarredura {
  organization_id: string;
  agent_id: string;
  trigger_config: unknown;
  channel_session_id: string | null;
  pipeline_ids: string[] | null;
}

export async function passarNaAberturaDaEquipe(
  db: pg.Pool,
  agora: Date,
  log: Logger,
): Promise<ResultadoDaPassagemNaAbertura> {
  const resultado: ResultadoDaPassagemNaAbertura = { agentes: 0, passadas: 0, falhas: 0 };
  const { rows: agentes } = await db.query<AgenteDaVarredura>(
    `select a.organization_id, a.id as agent_id, v.trigger_config, v.channel_session_id, v.pipeline_ids
       from ai_agents a
       join ai_agent_versions v on v.id = a.published_version_id and v.organization_id = a.organization_id
       join organizations o on o.id = a.organization_id and o.status = 'active'
      where a.is_active = true and a.paused_at is null and a.archived_at is null
        and v.trigger_config #>> '{filters,business_hours,modo}' = 'fora'
        and (v.trigger_config #> '{filters,business_hours,passagem_na_abertura,ligada}') = 'true'::jsonb`,
  );

  for (const agente of agentes) {
    const janela = lerJanelaDeAtendimento(agente.trigger_config);
    const config = lerPassagemNaAbertura(agente.trigger_config);
    if (janela === null || janela.modo !== "fora" || !config.ligada) continue;
    if (!intervaloAberto(janela, agora)) continue;
    const funis = (agente.pipeline_ids ?? []).filter((id) => UUID_RX.test(id));
    if (funis.length === 0) continue; // sem funil não há como saber quem é da IA
    resultado.agentes += 1;

    const { rows: conversas } = await db.query<{ conversation_id: string; contact_id: string }>(
      `select distinct on (c.contact_id) c.id as conversation_id, c.contact_id
         from conversations c
         join contacts ct on ct.organization_id = c.organization_id and ct.id = c.contact_id
        where c.organization_id = $1
          and ($2::uuid is null or c.channel_session_id = $2::uuid)
          and c.status in ('ai_handling', 'open')
          and c.assigned_to_user_id is null
          and coalesce(c.is_group, false) = false
          and (c.bot_silenced_until is null or c.bot_silenced_until < now())
          and ct.force_human = false
          and exists (
            select 1 from crm_leads l
             where l.organization_id = c.organization_id
               and l.contact_id = c.contact_id
               and l.status = 'open'
               and l.pipeline_id = any($3::uuid[])
               and not (l.stage_id = any($4::uuid[])))
        order by c.contact_id, c.last_message_at desc nulls last
        limit $5`,
      [
        agente.organization_id,
        agente.channel_session_id,
        funis,
        config.etapasQueFicam,
        LIMITE_POR_AGENTE,
      ],
    );

    for (const conversa of conversas) {
      try {
        const ids = {
          tenantId: agente.organization_id,
          leadId: conversa.contact_id,
          conversationId: conversa.conversation_id,
        };
        const briefing = montarBriefingDaPassagem({
          checkpoint: await latestCheckpoint(db, ids.tenantId, ids.leadId),
          pendentesDoCliente: [],
          motivo: { codigo: HANDOFF_REASON_HORARIO_DA_EQUIPE },
        });
        await performHumanHandoff(db, ids, {
          reason: HANDOFF_REASON_HORARIO_DA_EQUIPE,
          conversationSummary: briefing.body,
          inboxTitle: TITULO_DO_HANDOFF_POR_HORARIO_DA_EQUIPE,
          passagem: {
            origem: "runtime_nativo",
            motivoCodigo: HANDOFF_REASON_HORARIO_DA_EQUIPE,
            briefing,
          },
          // Sem aviso de propósito, como a passagem das 8h do Abil: quem chega é a
          // equipe, que fala com o cliente no horário dela.
          avisoAoLead: { avisado: false, porque: "passagem no começo do horário da equipe: a equipe é quem fala com o cliente" },
          log,
        });
        resultado.passadas += 1;
      } catch (err) {
        resultado.falhas += 1;
        log.warn("passagem na abertura falhou para uma conversa — fica para a próxima rodada", {
          organization_id: agente.organization_id,
          conversation_id: conversa.conversation_id,
          error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
        });
      }
    }
  }
  return resultado;
}
