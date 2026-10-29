"use client";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";

/** O corpo de `GET /api/v1/metrics/csat` (Nautilus). */
export interface CsatMetrics {
  window: { from: string; to: string };
  enviadas: number;
  respostas: number;
  taxa_de_resposta_pct: number | null;
  media: number | null;
  satisfeitos_pct: number | null;
  distribuicao: [number, number, number, number, number];
  por_atendente: Array<{
    user_id: string | null;
    enviadas: number;
    respostas: number;
    media: number | null;
    satisfeitos_pct: number | null;
  }>;
}

export function useCsatMetrics() {
  return useQuery({
    queryKey: ["metrics", "csat"],
    queryFn: async () => apiClient.get<{ data: CsatMetrics }>("/api/v1/metrics/csat"),
    staleTime: 30_000,
  });
}
