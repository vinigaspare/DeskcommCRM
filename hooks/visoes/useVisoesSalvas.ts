"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";
import type { TelaComVisao, VisaoSalva } from "@/lib/visoes-salvas/regras";

const chave = (tela: TelaComVisao) => ["visoes-salvas", tela] as const;

/** Nautilus: as visões salvas de quem está logado, na tela pedida. */
export function useVisoesSalvas(tela: TelaComVisao) {
  const qc = useQueryClient();
  const lista = useQuery({
    queryKey: chave(tela),
    staleTime: 60_000,
    queryFn: () => apiClient.get<{ data: VisaoSalva[] }>(`/api/v1/visoes-salvas?tela=${tela}`),
    // Resposta fora do formato (rota antiga, teste com rede falsa) vira lista vazia.
    select: (res) => (Array.isArray(res?.data) ? res.data : []),
  });
  const salvar = useMutation({
    mutationFn: (args: { nome: string; filtros: Record<string, unknown> }) =>
      apiClient.post<{ data: VisaoSalva }>("/api/v1/visoes-salvas", { tela, ...args }),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: chave(tela) }),
  });
  const apagar = useMutation({
    mutationFn: (id: string) => apiClient.delete<void>(`/api/v1/visoes-salvas/${id}`),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: chave(tela) }),
  });
  return { lista, salvar, apagar };
}
