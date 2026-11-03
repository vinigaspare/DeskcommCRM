"use client";
import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api/client";
import type {
  LinhaDeCampanhaGoogle,
  TabelaDeCampanhasGoogle,
} from "@/lib/plataformas-de-anuncio/google/tabela-de-campanhas";

/**
 * O hook da tela de Google Ads (Nautilus 6.9). Mesmas escolhas de
 * `useMetaAds.ts`: `retry: false` porque re-tentar uma credencial recusada só
 * gasta cota para chegar à mesma frase, e nada de refetch sozinho, porque o
 * único gatilho é o botão Atualizar.
 */
export interface CampanhasGoogleResposta {
  campanhas: LinhaDeCampanhaGoogle[];
  totais: TabelaDeCampanhasGoogle["totais"];
  moeda: string | null;
  conta: string;
  periodo: { from: string; to: string };
  lido_em: string;
}

export function useGoogleCampaigns({ de, ate }: { de: string; ate: string }) {
  return useQuery({
    queryKey: ["ads", "google", "campaigns", de, ate],
    queryFn: async () => {
      const qs = new URLSearchParams({ from: de, to: ate });
      return apiClient.get<{ data: CampanhasGoogleResposta }>(`/api/v1/ads/google/campaigns?${qs}`, {
        // A rota espera uma chamada ao Google com teto de 15s, mais a renovação
        // do token. O padrão de 10s do apiClient abortaria antes do servidor.
        timeoutMs: 40_000,
      });
    },
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
