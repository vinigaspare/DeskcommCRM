"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";
import type {
  CanalComContagem,
  CanalDoChat,
  MencaoNaoLida,
  MensagemComFio,
  MensagemDoChat,
} from "@/lib/chat-da-equipe/regras";

/**
 * Nautilus: o chat da equipe na tela.
 *
 * Sem tempo real de banco (as tabelas são server-only): a conversa aberta se
 * relê a cada 4 segundos, a lista de canais a cada 20 e o número do menu a
 * cada 30. É o mesmo ritmo do chat do site, e basta para conversa de equipe.
 */
const RAIZ = "chat-da-equipe";
export const chavesDoChat = {
  canais: (comArquivados: boolean) => [RAIZ, "canais", comArquivados] as const,
  mensagens: (canalId: string) => [RAIZ, "mensagens", canalId] as const,
  fio: (mensagemId: string) => [RAIZ, "fio", mensagemId] as const,
  naoLidas: [RAIZ, "nao-lidas"] as const,
};

export interface ListaDeCanais {
  canais: CanalComContagem[];
  arquivados: CanalDoChat[];
  total: number;
  gerencia: boolean;
}

export interface PaginaDoCanal {
  canal: CanalDoChat;
  mensagens: MensagemComFio[];
  tem_mais: boolean;
}

export interface FioDaMensagem {
  mensagem: MensagemDoChat;
  respostas: MensagemDoChat[];
}

export interface NaoLidasDoChat {
  total: number;
  mencoes: MencaoNaoLida[];
}

export function useCanaisDoChat(comArquivados: boolean) {
  return useQuery({
    queryKey: chavesDoChat.canais(comArquivados),
    refetchInterval: 20_000,
    queryFn: async () =>
      (await apiClient.get<{ data: ListaDeCanais }>(
        `/api/v1/chat-da-equipe/canais${comArquivados ? "?arquivados=1" : ""}`,
      )).data,
  });
}

export function useMensagensDoCanal(canalId: string | null) {
  return useQuery({
    queryKey: chavesDoChat.mensagens(canalId ?? ""),
    enabled: !!canalId,
    refetchInterval: 4_000,
    queryFn: async () =>
      (await apiClient.get<{ data: PaginaDoCanal }>(`/api/v1/chat-da-equipe/canais/${canalId}/mensagens`)).data,
  });
}

/** Uma página mais antiga do canal, pedida pelo botão "ver anteriores". */
export async function buscarMensagensAnteriores(canalId: string, antes: string): Promise<PaginaDoCanal> {
  return (
    await apiClient.get<{ data: PaginaDoCanal }>(
      `/api/v1/chat-da-equipe/canais/${canalId}/mensagens?antes=${encodeURIComponent(antes)}`,
    )
  ).data;
}

export function useFioDaMensagem(mensagemId: string | null) {
  return useQuery({
    queryKey: chavesDoChat.fio(mensagemId ?? ""),
    enabled: !!mensagemId,
    refetchInterval: 4_000,
    queryFn: async () =>
      (await apiClient.get<{ data: FioDaMensagem }>(`/api/v1/chat-da-equipe/mensagens/${mensagemId}/fio`)).data,
  });
}

/** O número do menu e as menções não lidas. Uma consulta só, dividida entre o contador e o aviso. */
export function useNaoLidasDoChat(enabled: boolean) {
  return useQuery({
    queryKey: chavesDoChat.naoLidas,
    enabled,
    refetchInterval: 30_000,
    staleTime: 10_000,
    queryFn: async () =>
      (await apiClient.get<{ data: NaoLidasDoChat }>("/api/v1/chat-da-equipe/nao-lidas")).data,
    // Resposta fora do formato (rota antiga, teste com rede falsa) vira zero.
    select: (d) => ({
      total: typeof d?.total === "number" ? d.total : 0,
      mencoes: Array.isArray(d?.mencoes) ? d.mencoes : [],
    }),
  });
}

export function useAcoesDoChat() {
  const qc = useQueryClient();
  const recontar = () => {
    void qc.invalidateQueries({ queryKey: [RAIZ, "canais"] });
    void qc.invalidateQueries({ queryKey: chavesDoChat.naoLidas });
  };

  const criarCanal = useMutation({
    mutationFn: async (args: { nome: string; descricao?: string | null }) =>
      (await apiClient.post<{ data: CanalComContagem }>("/api/v1/chat-da-equipe/canais", args)).data,
    onError: showApiError,
    onSuccess: recontar,
  });

  const arquivarCanal = useMutation({
    mutationFn: async (args: { canalId: string; arquivado: boolean }) =>
      (await apiClient.patch<{ data: CanalDoChat }>(`/api/v1/chat-da-equipe/canais/${args.canalId}`, {
        arquivado: args.arquivado,
      })).data,
    onError: showApiError,
    onSuccess: recontar,
  });

  const enviar = useMutation({
    mutationFn: async (args: { canalId: string; corpo: string; resposta_a?: string | null }) =>
      (await apiClient.post<{ data: MensagemComFio }>(`/api/v1/chat-da-equipe/canais/${args.canalId}/mensagens`, {
        corpo: args.corpo,
        resposta_a: args.resposta_a ?? null,
      })).data,
    onError: showApiError,
    onSuccess: (_m, args) => {
      void qc.invalidateQueries({ queryKey: chavesDoChat.mensagens(args.canalId) });
      if (args.resposta_a) void qc.invalidateQueries({ queryKey: chavesDoChat.fio(args.resposta_a) });
    },
  });

  const abrirDireta = useMutation({
    mutationFn: async (com: string) =>
      (await apiClient.post<{ data: CanalComContagem }>("/api/v1/chat-da-equipe/diretas", { com })).data,
    onError: showApiError,
    onSuccess: recontar,
  });

  // Mensagem com arquivo: multipart, fora do `apiClient` (que só manda JSON).
  const enviarComAnexos = useMutation({
    mutationFn: async (args: { canalId: string; corpo: string; arquivos: File[]; resposta_a?: string | null }) => {
      const form = new FormData();
      for (const f of args.arquivos) form.append("file", f);
      form.append("corpo", args.corpo);
      if (args.resposta_a) form.append("resposta_a", args.resposta_a);
      const res = await fetch(`/api/v1/chat-da-equipe/canais/${args.canalId}/anexos`, { method: "POST", body: form });
      const json = (await res.json().catch(() => null)) as { data?: MensagemComFio; error?: { message?: string } } | null;
      if (!res.ok || !json?.data) throw new Error(json?.error?.message ?? "Não consegui mandar o arquivo.");
      return json.data;
    },
    onError: showApiError,
    onSuccess: (_m, args) => {
      void qc.invalidateQueries({ queryKey: chavesDoChat.mensagens(args.canalId) });
      if (args.resposta_a) void qc.invalidateQueries({ queryKey: chavesDoChat.fio(args.resposta_a) });
    },
  });

  // Editar e apagar mexem numa mensagem que pode estar no canal ou no fio: relê os dois.
  const releTudo = () => void qc.invalidateQueries({ queryKey: [RAIZ] });

  const editar = useMutation({
    mutationFn: async (args: { mensagemId: string; corpo: string }) =>
      (await apiClient.patch<{ data: MensagemDoChat }>(`/api/v1/chat-da-equipe/mensagens/${args.mensagemId}`, {
        corpo: args.corpo,
      })).data,
    onError: showApiError,
    onSuccess: releTudo,
  });

  const apagar = useMutation({
    mutationFn: async (mensagemId: string) =>
      (await apiClient.delete<{ data: MensagemDoChat }>(`/api/v1/chat-da-equipe/mensagens/${mensagemId}`)).data,
    onError: showApiError,
    onSuccess: releTudo,
  });

  const marcarLido = useMutation({
    mutationFn: async (canalId: string) =>
      apiClient.post<unknown>(`/api/v1/chat-da-equipe/canais/${canalId}/lido`, {}),
    onSuccess: recontar,
  });

  return { criarCanal, arquivarCanal, abrirDireta, enviar, enviarComAnexos, editar, apagar, marcarLido };
}
