"use client";

import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api/client";

export interface SetorDaOrg {
  id: string;
  name: string;
}

/**
 * Os setores da empresa, para o filtro e o selo da Inbox.
 *
 * Com o módulo desligado a rota responde 404, e isso não é erro nesta tela: é uma
 * lista vazia, e sem setor o filtro nem aparece.
 */
export function useSetoresDaOrg() {
  return useQuery<SetorDaOrg[]>({
    queryKey: ["setores-da-org"],
    queryFn: async () => {
      try {
        const setores = await apiClient.get<SetorDaOrg[]>("/api/v1/attendants/sectors");
        return Array.isArray(setores) ? setores : [];
      } catch {
        return [];
      }
    },
    staleTime: 5 * 60 * 1000,
  });
}
