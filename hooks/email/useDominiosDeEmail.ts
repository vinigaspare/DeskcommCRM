"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";

/** Nautilus: um registro DNS que a empresa põe no provedor do domínio. */
export interface RegistroDnsDoDominio {
  registro: string;
  tipo: string;
  nome: string;
  valor: string;
  prioridade?: number;
  status: string;
}

export interface DominioDeEmail {
  id: string;
  dominio: string;
  status: string;
  registros: RegistroDnsDoDominio[];
  verificado_em: string | null;
  conferido_em: string | null;
  /** Até quando o DNS pode conferir; depois o domínio sai da lista. `null` quando já verificou. */
  expira_em: string | null;
}

const CHAVE = ["email-dominios"] as const;

export function useDominiosDeEmail(ativo = true) {
  return useQuery({
    queryKey: CHAVE,
    enabled: ativo,
    queryFn: () => apiClient.get<{ data: DominioDeEmail[] }>("/api/v1/email/dominios"),
    select: (r) => r.data,
  });
}

export function useConectarDominio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dominio: string) => apiClient.post<{ data: DominioDeEmail }>("/api/v1/email/dominios", { dominio }),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

export function useConferirDominio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClient.post<{ data: DominioDeEmail }>(`/api/v1/email/dominios/${id}/conferir`, {}),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

export function useRemoverDominio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClient.delete<{ data: { id: string; removido: boolean } }>(`/api/v1/email/dominios/${id}`),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

export function useWebhookDoEmail() {
  return useQuery({
    queryKey: ["email-webhook"],
    queryFn: () =>
      apiClient.get<{ data: { cadastrado: boolean; pode_cadastrar: boolean } }>("/api/v1/email/webhook"),
    select: (r) => r.data,
  });
}

export function useCadastrarWebhookDoEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiClient.post<{ data: { cadastrado: boolean } }>("/api/v1/email/webhook", {}),
    onError: showApiError,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email-webhook"] }),
  });
}
