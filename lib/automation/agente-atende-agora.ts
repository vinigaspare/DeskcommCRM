/**
 * "O AGENTE ATENDE AGORA?" COMO CAMPO DE CONDIÇÃO DAS REGRAS.
 *
 * Pedido da editora (27/11/2026): o lead que chega no horário da equipe vai
 * direto para uma pessoa, e o que chega à noite, no fim de semana ou no feriado
 * recebe a abertura da IA. A regra precisava perguntar pelo horário, e a fonte
 * do horário já existe: a janela da versão publicada do agente
 * (`lib/agent-engine/agent/janela-de-atendimento.ts`, com modo e feriados).
 * Repetir o horário dentro da regra seria a segunda fonte da mesma verdade — a
 * que fica errada no primeiro feriado novo.
 *
 * O campo: `agente_atende_agora.<id do agente>`, booleano. `true` = o agente
 * atende agora pela janela dele (sem janela, sempre). Agente sem versão
 * publicada, arquivado ou pausado: campo AUSENTE, e `eq true` é falso — a regra
 * segue o ramo "não", que é o da pessoa. Só é calculado quando alguma regra do
 * evento cita o campo: o resto não paga a consulta.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  agenteAtendeAgora,
  lerJanelaDeAtendimento,
} from "@/lib/agent-engine/agent/janela-de-atendimento";

export const CAMPO_AGENTE_ATENDE_AGORA = "agente_atende_agora";

/** Alguma das regras (condições ou passos) cita o campo? */
export function regrasCitamAgenteAtendeAgora(
  regras: ReadonlyArray<{ conditions?: unknown; actions?: unknown }>,
): boolean {
  return regras.some((r) =>
    JSON.stringify([r.conditions ?? null, r.actions ?? null]).includes(
      `"${CAMPO_AGENTE_ATENDE_AGORA}.`,
    ),
  );
}

export async function agentesQueAtendemAgora(
  admin: SupabaseClient,
  organizationId: string,
  agora: Date,
): Promise<Record<string, boolean>> {
  const { data, error } = await admin
    .from("ai_agents")
    .select(
      "id, is_active, paused_at, ai_agent_versions!ai_agents_published_version_id_fkey(trigger_config)",
    )
    .eq("organization_id", organizationId)
    .is("archived_at", null)
    .not("published_version_id", "is", null);
  if (error) throw new Error(`ai_agents: ${error.message}`);
  const out: Record<string, boolean> = {};
  for (const a of (data ?? []) as unknown as Array<{
    id: string;
    is_active: boolean;
    paused_at: string | null;
    ai_agent_versions: { trigger_config: unknown } | Array<{ trigger_config: unknown }> | null;
  }>) {
    if (!a.is_active || a.paused_at !== null) continue;
    // O embed por FK many-to-one volta como OBJETO em runtime, mas os tipos
    // gerados o declaram como lista (mesmo cuidado do cron handoff-devolucao).
    const versao = Array.isArray(a.ai_agent_versions)
      ? a.ai_agent_versions[0]
      : a.ai_agent_versions;
    if (!versao) continue;
    out[a.id] = agenteAtendeAgora(lerJanelaDeAtendimento(versao.trigger_config), agora);
  }
  return out;
}
