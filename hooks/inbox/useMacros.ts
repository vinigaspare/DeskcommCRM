"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";
import type { Macro } from "@/lib/macros/regras";

const CHAVE = ["macros"] as const;

/** Nautilus: as macros da empresa, para a Inbox e para o cadastro. */
export function useMacros(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: CHAVE,
    enabled: opts?.enabled ?? true,
    staleTime: 60_000,
    queryFn: () => apiClient.get<{ data: Macro[] }>("/api/v1/settings/macros"),
    select: (res) => res.data,
  });
}

export function useSalvarMacros() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (macros: Macro[]) => apiClient.put<{ data: Macro[] }>("/api/v1/settings/macros", { macros }),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}
