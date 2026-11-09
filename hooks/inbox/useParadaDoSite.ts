"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

/**
 * O chat do site desta conversa parado a pedido do visitante sem prova de posse
 * (migration 9949), e o gesto de reabrir. Só pergunta quando a conversa é do canal
 * do site: as outras nunca param assim.
 */
export function useParadaDoSite(conversationId: string | null, ehDoSite: boolean) {
  const qc = useQueryClient();
  const t = useT();
  const chave = ["parada-do-site", conversationId];
  const consulta = useQuery({
    queryKey: chave,
    enabled: !!conversationId && ehDoSite,
    refetchInterval: 30_000,
    queryFn: () =>
      apiClient
        .get<{ data: { parado_em: string | null } }>(`/api/v1/conversations/${conversationId}/parada-do-site`)
        .then((r) => r.data),
  });
  const reabrir = useMutation({
    mutationFn: () => apiClient.delete(`/api/v1/conversations/${conversationId}/parada-do-site`),
    onSuccess: () => {
      qc.setQueryData(chave, { parado_em: null });
      toast.success(t("Chat do site reaberto."));
    },
    onError: showApiError,
  });
  return { paradoEm: consulta.data?.parado_em ?? null, reabrir };
}
