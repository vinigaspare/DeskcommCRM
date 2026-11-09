/**
 * TETO DE TURNOS DE IA POR CONTATO POR DIA.
 *
 * ═══ POR QUE EXISTE ═══
 *
 * Quem manda mensagem faz o agente rodar turnos pagos na chave da empresa. O
 * teto de gasto mensal só vincula se um admin o armar (nasce desligado), e não
 * havia contagem nenhuma de turnos por contato: um único número (ou visitante
 * do chat do site) podia fazer o agente rodar sem parar enquanto escrevesse.
 *
 * Decisão do dono do produto (09/11/2026): 60 turnos de IA por contato por dia,
 * ajustável pela empresa em Uso de IA › Orçamento
 * (`ai_budgets.max_ai_turns_per_contact_day`). Ao bater o teto, o turno não
 * roda e a conversa vai para a equipe, pelo mesmo caminho do teto de gasto
 * (`comHandoffSeOrcamentoAcabar` em `inbound-turn.ts`).
 *
 * ═══ COMO CONTA ═══
 *
 * "Dia" são as últimas 24 horas, sem fuso: uma janela móvel não tem virada à
 * meia-noite para alguém explorar. Conta-se uma linha por turno real em
 * `agent_turn_traces` (a chave é o job, gravada por `runAgentTurn` em todo
 * turno), menos os devolvidos à fila (`aborted`: não rodaram), menos os que
 * este próprio teto recusou, menos o job corrente (a tentativa anterior dele).
 *
 * ═══ ERRA PARA O LADO QUE NÃO CALA ═══
 *
 * Leitura que falha deixa o turno seguir e loga, como o teto de gasto: errar
 * frouxo custa centavos e aparece em Uso de IA; errar duro calaria o
 * atendimento de todo mundo por um soluço de banco.
 */
import type pg from 'pg';

import type { Logger } from '../obs/logger';

/** O teto quando a empresa nunca mexeu nele (ou nem tem linha em `ai_budgets`). */
export const LIMITE_PADRAO_DE_TURNOS_POR_CONTATO_POR_DIA = 60;

/** O `name` do erro, que é o `error_code` gravado no traço do turno recusado. */
export const CODIGO_DO_LIMITE_DE_TURNOS = 'limite_de_turnos_do_contato';

export class LimiteDeTurnosDoContatoError extends Error {
  override readonly name = CODIGO_DO_LIMITE_DE_TURNOS;
  /**
   * Veto de negócio, não incidente: tentar de novo daqui a um minuto dá o mesmo
   * resultado. A fila (`workers/agent-worker/main.ts`) manda o job ao
   * `cancelJob`, como faz com o teto de gasto.
   */
  readonly terminal = true;
  constructor(
    readonly turnos: number,
    readonly limite: number,
  ) {
    super(
      `limite de ${limite} turnos de IA por contato em 24 horas atingido (${turnos} turnos) — ` +
        'o turno não rodou e a conversa foi para a equipe; ajuste em Uso de IA › Orçamento',
    );
  }
}

/** O limite em vigor: o da empresa, ou o padrão quando não há valor válido. */
export function limiteEmVigor(daEmpresa: number | null | undefined): number {
  return typeof daEmpresa === 'number' && Number.isInteger(daEmpresa) && daEmpresa >= 1
    ? daEmpresa
    : LIMITE_PADRAO_DE_TURNOS_POR_CONTATO_POR_DIA;
}

const SQL_DO_LIMITE = `
  select
    (select b.max_ai_turns_per_contact_day from ai_budgets b where b.organization_id = $1) as limite,
    (select count(*)::int from agent_turn_traces t
      where t.organization_id = $1
        and t.contact_id = $2
        and t.job_id is not null
        and t.job_id <> $3
        and not t.is_dry_run
        and t.status <> 'aborted'
        and coalesce(t.error_code, '') <> $4
        and t.created_at > now() - interval '24 hours') as turnos`;

/**
 * Lança `LimiteDeTurnosDoContatoError` quando o contato já gastou o teto de
 * turnos nas últimas 24 horas. Nunca lança por falha de leitura.
 */
export async function conferirLimiteDeTurnos(
  pool: Pick<pg.Pool, 'query'>,
  turno: { tenantId: string; leadId: string; jobId: string },
  log: Logger,
): Promise<void> {
  let limite: number;
  let turnos: number;
  try {
    const { rows } = await pool.query<{ limite: number | null; turnos: number | null }>(SQL_DO_LIMITE, [
      turno.tenantId,
      turno.leadId,
      turno.jobId,
      CODIGO_DO_LIMITE_DE_TURNOS,
    ]);
    limite = limiteEmVigor(rows[0]?.limite ?? null);
    turnos = Number(rows[0]?.turnos ?? 0);
  } catch (err) {
    log.warn('limite de turnos por contato não pôde ser lido — o turno SEGUE sem ele', {
      error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
    });
    return;
  }
  if (turnos >= limite) throw new LimiteDeTurnosDoContatoError(turnos, limite);
}
