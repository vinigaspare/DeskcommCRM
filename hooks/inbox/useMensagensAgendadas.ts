"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";

/** Nautilus: a mensagem que o atendente agendou na conversa. */
export interface MensagemAgendada {
  id: string;
  conversation_id: string;
  body: string;
  send_at: string;
  status: "pending" | "sending" | "failed";
  cancel_if_replied: boolean;
  error_message: string | null;
  created_by: string;
  created_at: string;
  /** `semanal`: ao sair, a próxima nasce 7 dias depois. */
  repeticao: "semanal" | null;
}

const chave = (conversationId: string | null) => ["scheduled-messages", conversationId] as const;

/**
 * A tabela é só do servidor, então não há realtime: a lista se renova a cada
 * 30 s (a rodada roda de minuto em minuto) e logo depois de agendar ou cancelar.
 */
export function useMensagensAgendadas(conversationId: string | null) {
  return useQuery({
    queryKey: chave(conversationId),
    enabled: !!conversationId,
    refetchInterval: 30_000,
    queryFn: () =>
      apiClient.get<{ data: MensagemAgendada[] }>(
        `/api/v1/conversations/${conversationId}/scheduled-messages`,
      ),
    select: (res) => res.data,
  });
}

export function useAgendarMensagem(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      body: string;
      send_at: string;
      cancel_if_replied: boolean;
      repeticao: "semanal" | null;
    }) =>
      apiClient.post<{ data: MensagemAgendada }>(
        `/api/v1/conversations/${conversationId}/scheduled-messages`,
        args,
      ),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: chave(conversationId) }),
  });
}

export function useCancelarMensagemAgendada(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiClient.delete<void>(`/api/v1/conversations/${conversationId}/scheduled-messages/${id}`),
    onError: showApiError,
    onSettled: () => qc.invalidateQueries({ queryKey: chave(conversationId) }),
  });
}
