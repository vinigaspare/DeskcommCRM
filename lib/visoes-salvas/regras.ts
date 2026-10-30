/**
 * NAUTILUS: AS VISÕES SALVAS — a combinação de filtros com nome, por pessoa.
 *
 * A visão guarda o estado de filtro da tela como estava quando foi salva. Quem
 * aplica é a própria tela, e ela NUNCA confia no que veio do banco: lê cada
 * campo pelo mesmo critério que usa para os filtros digitados. Assim uma visão
 * antiga, de antes de um filtro mudar, aplica o que ainda faz sentido e ignora o
 * resto, em vez de quebrar a tela.
 */
import { z } from "zod";

import type { InboxFiltersValue, InboxTab } from "@/components/inbox/InboxFilters";
import { MODOS_DE_ETIQUETA } from "@/lib/inbox/marcador-da-conversa";
import { CONTACT_ORDER_BY } from "@/lib/schemas/contacts";

export const TELAS_COM_VISAO = ["inbox", "funil", "contatos"] as const;
export type TelaComVisao = (typeof TELAS_COM_VISAO)[number];

/** Visões por pessoa em cada tela. Mais que isso deixa de ser atalho. */
export const MAX_VISOES_POR_TELA = 30;

export interface VisaoSalva {
  id: string;
  tela: TelaComVisao;
  nome: string;
  filtros: Record<string, unknown>;
  created_at: string;
}

export const visaoEntradaSchema = z.object({
  tela: z.enum(TELAS_COM_VISAO),
  nome: z.string().trim().min(1).max(60),
  filtros: z
    .record(z.string(), z.unknown())
    .refine((f) => JSON.stringify(f).length <= 4000, "filtros grandes demais"),
});

const ABAS: readonly InboxTab[] = ["unassigned", "mine", "all", "closed", "archived", "ai"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function texto(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v.length <= max ? v : undefined;
}

/**
 * Os filtros da Inbox que a visão guardou, lidos campo a campo. Só sai o que
 * tem o formato certo; o resto cai no padrão da tela.
 */
export function filtrosDaInboxSalvos(bruto: Record<string, unknown>): InboxFiltersValue {
  const tab = ABAS.includes(bruto.tab as InboxTab) ? (bruto.tab as InboxTab) : "all";
  const etiquetas = Array.isArray(bruto.tag)
    ? bruto.tag.filter((t): t is string => typeof t === "string" && t.length > 0 && t.length <= 60).slice(0, 20)
    : texto(bruto.tag, 60);
  const modo = MODOS_DE_ETIQUETA.includes(bruto.tagMode as (typeof MODOS_DE_ETIQUETA)[number])
    ? (bruto.tagMode as (typeof MODOS_DE_ETIQUETA)[number])
    : undefined;
  const canal = typeof bruto.channel_session_id === "string" && UUID.test(bruto.channel_session_id)
    ? bruto.channel_session_id
    : undefined;
  const atendente = typeof bruto.assigned_to === "string" && UUID.test(bruto.assigned_to) && tab !== "mine"
    ? bruto.assigned_to
    : undefined;
  return {
    tab,
    search: texto(bruto.search, 200) ?? "",
    onlyUnread: bruto.onlyUnread === true,
    onlyGroups: bruto.onlyGroups === true,
    ...(canal ? { channel_session_id: canal } : {}),
    ...(etiquetas && (typeof etiquetas === "string" || etiquetas.length > 0) ? { tag: etiquetas } : {}),
    ...(modo ? { tagMode: modo } : {}),
    ...(atendente ? { assigned_to: atendente } : {}),
  };
}

/** O que a Inbox guarda: o mesmo objeto, sem campo vazio. */
export function filtrosDaInboxParaSalvar(v: InboxFiltersValue): Record<string, unknown> {
  const saida: Record<string, unknown> = { tab: v.tab };
  if (v.search.trim()) saida.search = v.search.trim();
  if (v.onlyUnread) saida.onlyUnread = true;
  if (v.onlyGroups) saida.onlyGroups = true;
  if (v.channel_session_id) saida.channel_session_id = v.channel_session_id;
  if (v.tag && (typeof v.tag === "string" || v.tag.length > 0)) saida.tag = typeof v.tag === "string" ? v.tag : [...v.tag];
  if (v.tagMode) saida.tagMode = v.tagMode;
  if (v.assigned_to) saida.assigned_to = v.assigned_to;
  return saida;
}

// ---------------------------------------------------------------------------
// Contatos
// ---------------------------------------------------------------------------

/** As colunas da tabela de Contatos que dá para esconder. O nome fica sempre. */
export const COLUNAS_DOS_CONTATOS = ["email", "telefone", "etiquetas", "ultima_atividade", "status"] as const;
export type ColunaDosContatos = (typeof COLUNAS_DOS_CONTATOS)[number];

export const TAMANHOS_DE_PAGINA_DOS_CONTATOS = [25, 50, 100] as const;

export interface FiltrosDosContatos {
  search: string;
  tags: string[];
  tagMode?: (typeof MODOS_DE_ETIQUETA)[number];
  source?: string;
  soPessoais: boolean;
  orderBy: (typeof CONTACT_ORDER_BY)[number];
  orderDir: "asc" | "desc";
  limit: (typeof TAMANHOS_DE_PAGINA_DOS_CONTATOS)[number];
  colunasOcultas: ColunaDosContatos[];
}

export const FILTROS_PADRAO_DOS_CONTATOS: FiltrosDosContatos = {
  search: "",
  tags: [],
  soPessoais: false,
  orderBy: "last_activity_at",
  orderDir: "desc",
  limit: 25,
  colunasOcultas: [],
};

/**
 * Os filtros de Contatos que a visão guardou, lidos campo a campo. A origem só
 * volta se ainda for uma das que a tela oferece (`origensValidas`).
 */
export function filtrosDosContatosSalvos(
  bruto: Record<string, unknown>,
  origensValidas: readonly string[],
): FiltrosDosContatos {
  const tags = Array.isArray(bruto.tags)
    ? bruto.tags.filter((t): t is string => typeof t === "string" && t.length > 0 && t.length <= 60).slice(0, 20)
    : [];
  const modo = MODOS_DE_ETIQUETA.includes(bruto.tagMode as (typeof MODOS_DE_ETIQUETA)[number])
    ? (bruto.tagMode as (typeof MODOS_DE_ETIQUETA)[number])
    : undefined;
  const ordem = CONTACT_ORDER_BY.includes(bruto.orderBy as (typeof CONTACT_ORDER_BY)[number])
    ? (bruto.orderBy as (typeof CONTACT_ORDER_BY)[number])
    : FILTROS_PADRAO_DOS_CONTATOS.orderBy;
  const limite = TAMANHOS_DE_PAGINA_DOS_CONTATOS.includes(bruto.limit as 25 | 50 | 100)
    ? (bruto.limit as 25 | 50 | 100)
    : FILTROS_PADRAO_DOS_CONTATOS.limit;
  const ocultas = Array.isArray(bruto.colunasOcultas)
    ? COLUNAS_DOS_CONTATOS.filter((c) => (bruto.colunasOcultas as unknown[]).includes(c))
    : [];
  const origem = typeof bruto.source === "string" && origensValidas.includes(bruto.source) ? bruto.source : undefined;
  return {
    search: texto(bruto.search, 200) ?? "",
    tags,
    ...(modo && tags.length > 1 ? { tagMode: modo } : {}),
    ...(origem ? { source: origem } : {}),
    soPessoais: bruto.soPessoais === true,
    orderBy: ordem,
    orderDir: bruto.orderDir === "asc" ? "asc" : bruto.orderDir === "desc" ? "desc" : FILTROS_PADRAO_DOS_CONTATOS.orderDir,
    limit: limite,
    colunasOcultas: ocultas,
  };
}

/** O que Contatos guarda: só o que difere do padrão da tela. */
export function filtrosDosContatosParaSalvar(v: FiltrosDosContatos): Record<string, unknown> {
  const saida: Record<string, unknown> = { orderBy: v.orderBy, orderDir: v.orderDir };
  if (v.search.trim()) saida.search = v.search.trim();
  if (v.tags.length > 0) saida.tags = [...v.tags];
  if (v.tagMode && v.tags.length > 1) saida.tagMode = v.tagMode;
  if (v.source) saida.source = v.source;
  if (v.soPessoais) saida.soPessoais = true;
  if (v.limit !== FILTROS_PADRAO_DOS_CONTATOS.limit) saida.limit = v.limit;
  if (v.colunasOcultas.length > 0) saida.colunasOcultas = [...v.colunasOcultas];
  return saida;
}
