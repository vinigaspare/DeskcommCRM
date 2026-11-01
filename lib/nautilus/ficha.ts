/**
 * NAUTILUS: A FICHA ÚNICA DO CLIENTE (repaginação, direção A).
 *
 * Uma página responde "o que está acontecendo com esta pessoa?": conversas de
 * todos os canais, negócios, tarefas abertas e a linha do tempo. Aqui ficam as
 * regras puras da página (ordem e resumo), para a tela só desenhar.
 */
import type { ChannelSummary } from "@/hooks/inbox/useConversationsRealtime";
import { formatCents } from "@/lib/money";

/** O que a ficha lê de cada conversa (subconjunto da lista do Inbox). */
export interface ConversaDaFicha {
  id: string;
  channel: string;
  status: string;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  assigned_to_user_name: string | null;
  unread_count_for_assignee: number;
  channel_sessions?: ChannelSummary | null;
}

/** Um negócio do cliente, como a rota `contacts/[id]/negocios` devolve. */
export interface NegocioDaFicha {
  id: string;
  title: string;
  status: "open" | "won" | "lost" | string;
  value_cents: number | null;
  currency: string | null;
  updated_at: string;
  stage_changed_at: string | null;
  closed_at: string | null;
  funil: string;
  etapa: string;
  /** O negócio é de outro contato e esta pessoa aparece nele como número adicional. */
  relacionado: boolean;
}

const ENCERRADAS = new Set(["closed", "archived"]);
const ORDEM_DO_NEGOCIO: Record<string, number> = { open: 0, won: 1, lost: 2 };

function instante(iso: string | null | undefined): number {
  return iso ? new Date(iso).getTime() : 0;
}

export function conversaEmAndamento(c: Pick<ConversaDaFicha, "status">): boolean {
  return !ENCERRADAS.has(c.status);
}

/** Em andamento primeiro; dentro de cada grupo, a mais recente primeiro. */
export function ordenarConversas<T extends ConversaDaFicha>(conversas: T[]): T[] {
  return [...conversas].sort((a, b) => {
    const grupo = Number(!conversaEmAndamento(a)) - Number(!conversaEmAndamento(b));
    return grupo !== 0 ? grupo : instante(b.last_message_at) - instante(a.last_message_at);
  });
}

/** Abertos, depois ganhos, depois perdidos; o mexido por último primeiro. */
export function ordenarNegocios<T extends NegocioDaFicha>(negocios: T[]): T[] {
  return [...negocios].sort((a, b) => {
    const grupo = (ORDEM_DO_NEGOCIO[a.status] ?? 3) - (ORDEM_DO_NEGOCIO[b.status] ?? 3);
    return grupo !== 0 ? grupo : instante(b.updated_at) - instante(a.updated_at);
  });
}

/** Quem cuida da conversa agora, numa frase curta. */
export function atendimentoDaConversa(
  c: Pick<ConversaDaFicha, "status" | "assigned_to_user_name">,
  t: (texto: string) => string,
): string {
  switch (c.status) {
    case "ai_handling":
      return t("IA atendendo");
    case "claimed":
      return c.assigned_to_user_name
        ? t("Com {nome}").replace("{nome}", c.assigned_to_user_name)
        : t("Com a equipe");
    case "open":
      return t("Na fila");
    case "closed":
      return t("Encerrada");
    case "archived":
      return t("Arquivada");
    default:
      return c.status;
  }
}

/** O cliente falou por último e ninguém da equipe respondeu ainda. */
export function esperandoResposta(c: Pick<ConversaDaFicha, "status" | "last_inbound_at" | "last_outbound_at">): boolean {
  if (!conversaEmAndamento(c) || !c.last_inbound_at) return false;
  return !c.last_outbound_at || c.last_inbound_at > c.last_outbound_at;
}

export interface ResumoDaFicha {
  conversasEmAndamento: number;
  negociosAbertos: number;
  /** Soma dos abertos por moeda, já escrita ("R$ 1.200,00"). Vazio quando nenhum tem valor. */
  valorAberto: string[];
  negociosGanhos: number;
  tarefasAbertas: number;
  ultimaMensagemEm: string | null;
}

export function resumoDaFicha(entrada: {
  conversas: ConversaDaFicha[];
  negocios: NegocioDaFicha[];
  tarefasAbertas: number;
}): ResumoDaFicha {
  const abertos = entrada.negocios.filter((n) => n.status === "open");
  const porMoeda = new Map<string, number>();
  for (const n of abertos) {
    if (!n.value_cents) continue;
    const moeda = n.currency ?? "BRL";
    porMoeda.set(moeda, (porMoeda.get(moeda) ?? 0) + n.value_cents);
  }
  const ultima = entrada.conversas
    .map((c) => c.last_message_at)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1);
  return {
    conversasEmAndamento: entrada.conversas.filter(conversaEmAndamento).length,
    negociosAbertos: abertos.length,
    valorAberto: [...porMoeda].map(([moeda, cents]) => formatCents(cents, moeda)),
    negociosGanhos: entrada.negocios.filter((n) => n.status === "won").length,
    tarefasAbertas: entrada.tarefasAbertas,
    ultimaMensagemEm: ultima ?? null,
  };
}
