/**
 * O QUE O RODÍZIO PERGUNTA AO MENU DE FILAS.
 *
 * O evento do rodízio nasce no INSERT da conversa, antes de o contato escolher, e
 * antes até de a mensagem dele existir. Sem segurar, o worker entrega a conversa e
 * o menu encontra dono. Por isso a conversa fica retida em dois estados:
 *
 * - `aguardando`: o menu foi aberto e o contato ainda não respondeu;
 * - `decidindo`: o menu está ligado, a conversa acabou de entrar, e o consumidor de
 *   `message.received` ainda não passou por ela. Ele sempre deixa uma linha neste
 *   episódio, inclusive para dizer que o menu não vale aqui (`dispensado`), então o
 *   normal é durar um tick. Parado o dreno, a tolerância solta a conversa: ficar
 *   sem menu é melhor que ficar sem dono.
 *
 * O evento é REAGENDADO, não concluído (`worker.ts`). Concluí-lo como faz a campanha
 * abriria uma janela: se o contato escolhe enquanto o worker processa, o pedido novo
 * cai no índice do evento em `processing`, o worker fecha `done` e a conversa fica
 * sem dono para sempre. Reagendado com folga, porque a fila do rodízio é FIFO e
 * única: muita conversa retida voltando todo minuto atrasaria as novas de todas as
 * empresas. Quem acorda o evento na hora é a saída do menu
 * (`fn_request_channel_routing` puxa o pendente para agora). Na janela estreita em que
 * a escolha chega com o evento em `processing`, a conversa espera o reagendamento:
 * atraso de até 5 minutos, nunca perda.
 *
 * Falha de leitura responde `nao`: errar para o lado de distribuir é o comportamento
 * de quem nunca ligou nada; errar para o outro deixaria o cliente sem ninguém.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { moduloLigado } from "@/lib/instalacao/modulos";

import { lerConfigMenuFilas } from "./config";

/** Quanto tempo a conversa recém-chegada espera o consumidor de mensagens decidir. */
export const TOLERANCIA_DO_DRENO_MS = 5 * 60 * 1000;

/** Quando o worker olha de novo a conversa retida. */
export const PROXIMA_OLHADA_MS: Record<Exclude<EsperaDoMenu, "nao">, number> = {
  aguardando: 5 * 60 * 1000,
  decidindo: 30 * 1000,
};

export type EsperaDoMenu = "nao" | "aguardando" | "decidindo";

export async function esperaDoMenu(
  admin: SupabaseClient,
  entrada: {
    organizationId: string;
    conversationId: string;
    serviceRevision: number | null;
    setorId: string | null;
    settings: unknown;
    ultimaEntradaEm: string | null;
    criadaEm: string | null;
    agora: Date;
  },
): Promise<EsperaDoMenu> {
  if (entrada.setorId) return "nao";
  if (entrada.serviceRevision === null) return "nao";
  const config = lerConfigMenuFilas(entrada.settings as Record<string, unknown> | null);
  if (!config.ativo) return "nao";
  if (!(await moduloLigado(admin, "setores"))) return "nao";

  const { data, error } = await admin
    .from("conversation_queue_menus")
    .select("status, deadline_at, sector_id, resolved_at")
    .eq("organization_id", entrada.organizationId)
    .eq("conversation_id", entrada.conversationId)
    .eq("service_revision", entrada.serviceRevision)
    .maybeSingle();
  if (error) return "nao";

  if (data) {
    const linha = data as {
      status: string;
      deadline_at: string | null;
      sector_id: string | null;
      resolved_at: string | null;
    };
    // O contato escolheu entre a leitura da conversa e esta: o `setorId` recebido está
    // velho, e seguir mandaria a conversa para fora do setor. Olha de novo. A
    // tolerância impede o laço caso o setor tenha sido tirado da conversa à mão.
    if (linha.status === "escolhido" && linha.sector_id) {
      const escolhidoEm = linha.resolved_at ? new Date(linha.resolved_at).getTime() : 0;
      return entrada.agora.getTime() - escolhidoEm < TOLERANCIA_DO_DRENO_MS ? "decidindo" : "nao";
    }
    if (linha.status !== "aguardando") return "nao";
    const prazo = linha.deadline_at ? new Date(linha.deadline_at).getTime() : 0;
    return prazo > entrada.agora.getTime() ? "aguardando" : "nao";
  }

  const referencia = entrada.ultimaEntradaEm ?? entrada.criadaEm;
  if (!referencia) return "nao";
  return entrada.agora.getTime() - new Date(referencia).getTime() < TOLERANCIA_DO_DRENO_MS
    ? "decidindo"
    : "nao";
}

/** Vale o setor da conversa? Módulo desligado não restringe ninguém, nem prende a conversa. */
export async function setorQueVale(admin: SupabaseClient, setorId: string | null): Promise<string | null> {
  if (!setorId) return null;
  return (await moduloLigado(admin, "setores")) ? setorId : null;
}

/** Quem é do setor, para cruzar com os elegíveis. Erro lança: sem saber, não se entrega. */
export async function membrosDoSetor(
  admin: SupabaseClient,
  organizationId: string,
  setorId: string,
): Promise<Set<string>> {
  const { data, error } = await admin
    .from("attendant_sector_members")
    .select("user_id")
    .eq("organization_id", organizationId)
    .eq("sector_id", setorId);
  if (error) throw new Error(`membros do setor: ${error.message}`);
  return new Set(((data ?? []) as Array<{ user_id: string }>).map((m) => m.user_id));
}
