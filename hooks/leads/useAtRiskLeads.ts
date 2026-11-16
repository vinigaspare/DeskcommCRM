"use client";
import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api/client";

/**
 * O tipo vem da ROTA, não é redigitado aqui. Uma cópia local já custou caro nesta
 * entrega: o dono-agente entrou na rota e o radar continuou exibindo "Sem dono"
 * porque a cópia não sabia da coluna nova — e o compilador não reclamou, porque
 * as duas versões eram válidas separadamente. Contrato duplicado é contrato que
 * diverge em silêncio.
 */
export type { AtRiskLead } from "@/app/api/v1/leads/at-risk/route";
import type { AtRiskLead } from "@/app/api/v1/leads/at-risk/route";
import type {
  DemandaSemProximoPasso,
  ParadosPorEtapa,
  PropostaEsperandoRevisao,
  PropostaVencidaSemRetomada,
} from "@/lib/leads/radar-de-risco";

export interface AtRiskData {
  items: AtRiskLead[];
  counts: { critico: number; em_risco: number; em_voo: number };
  total: number;
  /** Invariante 4 (passo 4 do cap. 5): demandas abertas sem próximo passo. */
  sem_proximo_passo: DemandaSemProximoPasso[];
  total_sem_proximo_passo: number;
  /** N3: negócios com proposta vencida e sem proposta mais nova. */
  propostas_vencidas_sem_retomada: PropostaVencidaSemRetomada[];
  /** C6: rascunhos com aviso de revisão aberto na Central. */
  propostas_esperando_revisao: PropostaEsperandoRevisao[];
  /** Base E (Radar). Opcionais para quem simula o hook com o formato de antes. */
  valor_em_risco?: { por_moeda: Record<string, number>; negocios: number };
  parados_por_etapa?: ParadosPorEtapa[];
}

/** Radar de risco (C1). Polling 60s — a atividade dos leads muda no worker/inbox. */
/**
 * `limite`: quantos itens a lista traz (a rota aceita de 1 a 200, e sem ele vale
 * 50). A tela do Radar pede 200: a lista vem ordenada por risco, com os "em voo"
 * por último, e com 50 eles ficavam de fora numa empresa com muito negócio parado.
 */
export function useAtRiskLeads(limite?: number) {
  return useQuery({
    queryKey: limite ? ["leads-at-risk", limite] : ["leads-at-risk"],
    refetchInterval: 60_000,
    queryFn: () =>
      apiClient
        .get<{ data: AtRiskData }>(limite ? `/api/v1/leads/at-risk?limit=${limite}` : `/api/v1/leads/at-risk`)
        .then((r) => r.data),
  });
}
