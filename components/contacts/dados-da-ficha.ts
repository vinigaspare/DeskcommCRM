"use client";

/**
 * As duas leituras que a ficha do contato e o resumo ao lado da lista dividem:
 * as conversas e os negócios da pessoa. Moram aqui, e não em cada tela, para a
 * chave do cache ser uma só: abrir a ficha depois do resumo não busca de novo.
 *
 * Cada uma lê da rota que já existe, então nada aqui decide o que a pessoa pode
 * ver: a RLS decide.
 */
import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api/client";
import type { ConversaDaFicha, NegocioDaFicha } from "@/lib/nautilus/ficha";

export function useConversasDoCliente(contactId: string, ligado = true) {
  return useQuery({
    queryKey: ["ficha", "conversas", contactId],
    enabled: ligado,
    queryFn: async () =>
      (
        await apiClient.get<{ data: ConversaDaFicha[] }>(
          `/api/v1/conversations?contact_id=${contactId}&limit=50`,
        )
      ).data,
  });
}

export function useNegociosDoCliente(contactId: string, ligado = true) {
  return useQuery({
    queryKey: ["ficha", "negocios", contactId],
    enabled: ligado,
    queryFn: async () =>
      (
        await apiClient.get<{ data: { negocios: NegocioDaFicha[] } }>(
          `/api/v1/contacts/${contactId}/negocios`,
        )
      ).data.negocios,
  });
}

/** A tarefa aberta que vence primeiro; sem prazo vai para o fim. */
export function proximaTarefa<T extends { due_date?: string | null }>(
  tarefas: readonly T[],
): T | null {
  let escolhida: T | null = null;
  for (const tarefa of tarefas) {
    if (!escolhida) {
      escolhida = tarefa;
      continue;
    }
    if (!tarefa.due_date) continue;
    if (!escolhida.due_date || tarefa.due_date < escolhida.due_date) escolhida = tarefa;
  }
  return escolhida;
}
