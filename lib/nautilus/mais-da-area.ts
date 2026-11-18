/**
 * NAUTILUS, base E: o "Mais" de cada área (Clientes, IA, Resultados).
 *
 * Revisão visual de 18/11/2026, lote 3: o desenho mostra cada tela do "Mais"
 * com um quadrado de ícone grande e de cor própria (azul, verde, âmbar), a
 * busca "Procurar em Clientes" no topo e o título da seção curto ("Dia a dia da
 * venda", sem o "O"). Este arquivo guarda as três regras, para o `NavHub` só
 * desenhar.
 *
 * A cor é da TELA, e não da posição dela na lista: com um módulo desligado a
 * lista encolhe, e a cor que andasse com a posição trocaria de tela. Tela que
 * não está no mapa fica no azul do destaque.
 */
import { casaComABusca } from "@/lib/nautilus/indice-de-ajustes";

export type CorNoMais = "azul" | "verde" | "ambar" | "cinza";

/**
 * Só tokens que o DESIGN.md já tem: o destaque suave (4.3) e os fundos de selo
 * de sucesso e de alerta (4.4); o cinza é a superfície elevada com o ícone no
 * neutro 600. Fundo claro e ícone na cor cheia, como nos desenhos de Clientes e
 * de IA.
 */
export const CLASSES_DA_COR: Readonly<Record<CorNoMais, string>> = {
  azul: "bg-accent-soft text-accent-500",
  verde: "bg-success-bg text-success",
  ambar: "bg-warning-bg text-warning",
  cinza: "bg-surface-elevated text-neutral-600",
};

/**
 * A cor de cada tela. O cinza fica para o que se liga à parte (empresas,
 * propostas, comandas, importações) e para o histórico, como no desenho.
 */
export const COR_NO_MAIS: Readonly<Record<string, CorNoMais>> = {
  // Clientes
  "/app/prospecting": "azul",
  "/app/kanban": "azul",
  "/app/campaigns": "ambar",
  "/app/contacts": "azul",
  "/app/tasks": "verde",
  "/app/tasks/planos": "ambar",
  "/app/calls": "verde",
  "/app/calls/campanhas": "verde",
  "/app/settings/tenant/pipelines": "azul",
  "/app/products": "verde",
  "/app/companies": "cinza",
  "/app/people": "cinza",
  "/app/proposals": "cinza",
  "/app/comandas": "cinza",
  "/app/imports": "cinza",
  // IA
  "/app/ai/agents": "azul",
  "/app/ai/knowledge/sources": "verde",
  "/app/ai/followups": "ambar",
  "/app/ai/atendimento": "ambar",
  "/app/ai/acompanhar": "azul",
  "/app/ai/knowledge/revisao": "azul",
  "/app/ai/cases": "verde",
  "/app/ai/inbox": "ambar",
  "/app/ai/proposals": "azul",
  "/app/ai/cases/avisos": "verde",
  "/app/ai/usage": "verde",
  "/app/ai/runs": "cinza",
  "/app/ai/routers": "azul",
  "/app/ai/credentials": "azul",
  "/app/ai/providers": "azul",
  "/app/ai/memory": "verde",
  "/app/ai/skills": "cinza",
  // Resultados
  "/app/painel": "azul",
  "/app/metrics": "verde",
  "/app/ads/meta": "ambar",
  "/app/ads/google": "ambar",
  "/app/ads/campanhas": "ambar",
  "/app/activities": "azul",
  "/app/faturamento": "verde",
  "/app/honorarios": "ambar",
  "/app/ai/evolution": "cinza",
  "/app/audit": "cinza",
};

export function corNoMais(href: string): CorNoMais {
  return COR_NO_MAIS[href] ?? "azul";
}

/**
 * O nome da seção no "Mais", como no desenho. O catálogo guarda a frase longa
 * ("O dia a dia da venda"), que o ⌘K e os outros idiomas já usam; o "Mais" usa
 * o nome curto.
 */
export const TITULO_NO_MAIS: Readonly<Record<string, string>> = {
  "O dia a dia da venda": "Dia a dia da venda",
  "Os números do período": "Números",
  "O histórico que se consulta": "Histórico",
};

export function tituloNoMais(secao: string): string {
  return TITULO_NO_MAIS[secao] ?? secao;
}

export interface ItemDoMais {
  href: string;
  titulo: string;
  descricao: string;
}

/**
 * A busca do "Mais": todas as palavras precisam aparecer no nome ou na frase da
 * tela, sem acento e sem caixa (a mesma régua do índice dos Ajustes). Seção sem
 * tela que case some.
 */
export function filtrarNoMais<S extends { itens: readonly ItemDoMais[] }>(secoes: readonly S[], termo: string): S[] {
  return secoes
    .map((s) => ({ ...s, itens: s.itens.filter((i) => casaComABusca(termo, i.titulo, i.descricao)) }))
    .filter((s) => s.itens.length > 0);
}
