"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

/**
 * O e-mail desta conversa parado a pedido do remetente sem prova de domínio
 * (migration 9952), e o gesto de reabrir. Só pergunta quando a conversa é do
 * canal de e-mail: as outras nunca param assim.
 */
export function useParadaDoEmail(conversationId: string | null, ehDoEmail: boolean) {
  const qc = useQueryClient();
  const t = useT();
  const chave = ["parada-do-email", conversationId];
  const consulta = useQuery({
    queryKey: chave,
    enabled: !!conversationId && ehDoEmail,
    refetchInterval: 30_000,
    queryFn: () =>
      apiClient
        .get<{ data: { parado_em: string | null } }>(`/api/v1/conversations/${conversationId}/parada-do-email`)
        .then((r) => r.data),
  });
  const reabrir = useMutation({
    mutationFn: () => apiClient.delete(`/api/v1/conversations/${conversationId}/parada-do-email`),
    onSuccess: () => {
      qc.setQueryData(chave, { parado_em: null });
      toast.success(t("E-mail da conversa reaberto."));
    },
    onError: showApiError,
  });
  return { paradoEm: consulta.data?.parado_em ?? null, reabrir };
}
