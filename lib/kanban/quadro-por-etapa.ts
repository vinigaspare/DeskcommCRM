/**
 * O QUADRO DO FUNIL POR ETAPA — a ponte entre a barra de filtros e o banco.
 *
 * ─── O que mudou ────────────────────────────────────────────────────────────
 *
 * O quadro lia o funil inteiro numa consulta só e filtrava em memória. O
 * PostgREST corta a resposta em 1.000 linhas: num funil de 17.669 negócios a
 * tela mostrava 1.000, colunas inteiras vinham vazias e a contagem, a soma e
 * os filtros erravam. Agora o banco (`fn_quadro_do_funil`, migration 9976)
 * filtra o funil INTEIRO e devolve, por etapa, o total exato, a soma por moeda
 * e só a página pedida (`CARDS_POR_ETAPA`). Cada coluna carrega o resto sob
 * pedido ("Carregar mais").
 *
 * ─── Por que este módulo existe ─────────────────────────────────────────────
 *
 * As regras de cada filtro continuam em `lib/kanban/filters.ts` (`applyFilters`),
 * e a função do banco as repete uma a uma. O que depende do RELÓGIO de quem olha
 * ou da CONFIGURAÇÃO do funil é resolvido aqui, uma vez, e chega pronto ao
 * banco: o "hoje" do "Só atrasados", o corte do "Só parados", a lista de motivos
 * de uma categoria de perda. Assim a SQL não reimplementa `categoriaDoMotivo`
 * nem `diaDeHojeLocal`, e a régua de cada uma segue escrita num lugar só.
 * `tests/invariants/quadro-do-funil-por-etapa.test.ts` roda `applyFilters` e a
 * função do banco sobre os MESMOS negócios e compara o resultado.
 */
import { DIAS_PARA_PARADO } from "@/lib/nautilus/inicio";
import {
  categoriaDoMotivo,
  motivosComCategoriaDoFunil,
} from "@/lib/leads/motivos-de-perda-do-funil";
import { CANONICAL_LOST_REASONS } from "@/lib/schemas/leads";
import { MOEDA_PADRAO } from "@/lib/money";
import type { Lead } from "@/lib/types/leads";

import {
  filtersToParams,
  type LeadFilters,
  marcadoresDoFiltro,
  parseAgentOwnerFilter,
} from "./filters";

/** A página de cada coluna: o que a tela mostra antes do "Carregar mais". */
export const CARDS_POR_ETAPA = 50;

/** O teto de uma página pedida pela URL. Acima disso a página é o teto. */
export const CARDS_POR_ETAPA_MAX = 200;

/**
 * Quantos cards uma coluna pode manter carregados no refetch (realtime, F5 do
 * cache). Passou disso, o refetch volta com o teto e a coluna oferece "Carregar
 * mais" de novo: o quadro não pode virar a leitura do funil inteiro por cliques.
 */
export const CARDS_CARREGADOS_MAX = 1000;

/**
 * O teto do Calendário. Ele não pagina por coluna: mostra os primeiros negócios
 * do funil filtrado (ordem do quadro) e DIZ quando há mais, em vez de cortar em
 * silêncio como o PostgREST cortava.
 */
export const TETO_DO_CALENDARIO = 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const MILISSEGUNDOS_POR_DIA = 86_400_000;

/**
 * Um dono que não é uuid não casa negócio nenhum — é o que `applyFilters` faz
 * com ele (compara e nunca acha). O banco recebe um uuid que nenhum negócio tem,
 * em vez de um cast que derrubaria a consulta.
 */
const DONO_QUE_NINGUEM_TEM = "00000000-0000-0000-0000-000000000000";

/** O `p_filtros` de `fn_quadro_do_funil`. Chave ausente = filtro desligado. */
export interface FiltrosDoQuadroNoBanco {
  dono_usuario?: string;
  dono_agente?: string;
  sem_dono?: true;
  status?: "open" | "won" | "lost";
  motivo?: string;
  motivos_da_categoria?: string[];
  etiquetas?: string[];
  modo?: "e" | "ou";
  busca?: string;
  busca_digitos?: string;
  atrasados_antes?: string;
  parados?: true;
}

/** O "hoje" que a tela mandou, se for uma data `YYYY-MM-DD` de verdade. */
export function hojeDaTela(bruto: string | null | undefined): string | null {
  if (!bruto || !DIA.test(bruto)) return null;
  const [ano, mes, dia] = bruto.split("-").map(Number) as [number, number, number];
  const conferido = new Date(Date.UTC(ano, mes - 1, dia));
  return conferido.getUTCFullYear() === ano &&
    conferido.getUTCMonth() === mes - 1 &&
    conferido.getUTCDate() === dia
    ? bruto
    : null;
}

/**
 * O corte de "parado": `estaParado` (lib/nautilus/funil.ts) compara a troca de
 * etapa e a última atividade com `agora - DIAS_PARA_PARADO` dias.
 */
export function corteDeParado(agora: Date): Date {
  return new Date(agora.getTime() - DIAS_PARA_PARADO * MILISSEGUNDOS_POR_DIA);
}

/**
 * Os motivos de perda que caem nesta categoria NESTE funil — a pergunta de
 * `applyFilters` ("a categoria do motivo do card é a escolhida?") feita ao
 * contrário. Os candidatos são os motivos cadastrados no funil e os canônicos:
 * `categoriaDoMotivo` só devolve categoria para um ou outro, então nenhum motivo
 * fora desta lista teria a categoria escolhida.
 */
export function motivosDaCategoriaNoFunil(categoria: string, settings: unknown): string[] {
  const candidatos = new Set<string>();
  for (const motivo of motivosComCategoriaDoFunil(settings)) candidatos.add(motivo.valor.trim());
  for (const canonico of CANONICAL_LOST_REASONS) candidatos.add(canonico);
  return [...candidatos].filter((m) => m && categoriaDoMotivo(m, settings) === categoria);
}

/**
 * Traduz a barra (`LeadFilters`) para o `p_filtros` do banco. É a MESMA leitura
 * de `applyFilters`, filtro por filtro, e por isso mora ao lado dela.
 */
export function filtrosDoQuadro(
  f: LeadFilters,
  ctx: { settings: unknown; hoje: string },
): FiltrosDoQuadroNoBanco {
  const saida: FiltrosDoQuadroNoBanco = {};

  if (f.owner === "unassigned") saida.sem_dono = true;
  else if (f.owner && f.owner !== "any") {
    const agente = parseAgentOwnerFilter(f.owner);
    if (f.owner.startsWith("agent:")) {
      saida.dono_agente = agente && UUID.test(agente) ? agente : DONO_QUE_NINGUEM_TEM;
    } else {
      saida.dono_usuario = UUID.test(f.owner) ? f.owner : DONO_QUE_NINGUEM_TEM;
    }
  }

  if (f.status && f.status !== "all") saida.status = f.status;
  if (f.lostReason) saida.motivo = f.lostReason;
  if (f.lostCategory)
    saida.motivos_da_categoria = motivosDaCategoriaNoFunil(f.lostCategory, ctx.settings);

  const marcadores = marcadoresDoFiltro(f.tag);
  if (marcadores.length > 0) {
    saida.etiquetas = marcadores;
    saida.modo = f.tagMode === "ou" ? "ou" : "e";
  }

  const busca = f.search?.trim().toLowerCase() ?? "";
  if (busca) {
    saida.busca = busca;
    const digitos = /^[\d\s()+.-]+$/.test(busca) ? busca.replace(/\D/g, "") : "";
    if (digitos) saida.busca_digitos = digitos;
  }

  if (f.overdueOnly) saida.atrasados_antes = ctx.hoje;
  if (f.stalledOnly) saida.parados = true;
  return saida;
}

/**
 * A pergunta que um quadro responde: a visão e os filtros, na forma canônica da
 * URL (`filtersToParams`). A tela e a rota a calculam pela MESMA função, e é
 * ela que diz se o quadro em cache ainda serve à barra atual (trocou o filtro,
 * busca de novo) e se a página de um "Carregar mais" ainda cabe nele.
 */
export function assinaturaDoQuadro(f: LeadFilters, visao: "quadro" | "calendario"): string {
  return `${visao}?${filtersToParams(f)}`;
}

// ─── O que o banco devolve ──────────────────────────────────────────────────

export interface MoedaDaColuna {
  /** `null` = negócio sem moeda declarada, que é a `MOEDA_PADRAO` (como o card). */
  moeda: string | null;
  soma_cents: number;
  /** Quantos negócios da coluna têm valor nesta moeda — ordena o cabeçalho. */
  com_valor: number;
  /** `null` quando a etapa não tem chance calibrada (a linha não aparece). */
  ponderado_cents: number | null;
}

/** O resumo de uma coluna, com os filtros, sobre a etapa INTEIRA. */
export interface ColunaDoQuadro {
  stage_id: string;
  /** Quantos negócios a coluna tem com os filtros — não quantos vieram. */
  total: number;
  /** Quantos da página já vieram: é o `offset` do próximo "Carregar mais". */
  carregados: number;
  moedas: MoedaDaColuna[];
  /** A primeira e a última posição da etapa inteira, sem filtro (arrasto). */
  primeira_posicao: number | null;
  ultima_posicao: number | null;
}

/** O resumo do funil (sem os filtros) — `ResumoDoFunil`. */
export interface ResumoDoFunilNoBanco {
  abertos: number;
  sem_valor: number;
  parados: number;
  abertos_por_etapa: Record<string, number>;
}

/** O que a barra oferece: o que existe no funil inteiro, sem os filtros. */
export interface OpcoesDoQuadro {
  etiquetas: string[];
  motivos: string[];
}

export interface RespostaDoBancoDoQuadro {
  etapas?: Array<{
    stage_id: string;
    total: number | string;
    moedas?: Array<{
      moeda: string | null;
      soma_cents: number | string;
      com_valor: number | string;
      ponderado_cents: number | string | null;
    }>;
    primeira_posicao: number | string | null;
    ultima_posicao: number | string | null;
  }>;
  cards?: Array<{ id: string; stage_id: string; posicao_seguinte: number | string | null }>;
  pedido?: {
    id: string;
    stage_id: string;
    no_filtro: boolean;
    posicao_seguinte: number | string | null;
  } | null;
  resumo?: {
    abertos: number | string;
    sem_valor: number | string;
    parados: number | string;
    abertos_por_etapa?: Record<string, number | string>;
  } | null;
  opcoes?: { etiquetas?: string[]; motivos?: string[] } | null;
}

/** `numeric`/`bigint` do jsonb chegam como número; `null` continua `null`. */
function numero(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** As colunas que o banco devolveu, na forma da tela. `carregados` é da página. */
export function colunasDaResposta(
  resposta: RespostaDoBancoDoQuadro | null | undefined,
  offset: number,
): Record<string, ColunaDoQuadro> {
  const naPagina = new Map<string, number>();
  for (const card of resposta?.cards ?? []) {
    naPagina.set(card.stage_id, (naPagina.get(card.stage_id) ?? 0) + 1);
  }
  const colunas: Record<string, ColunaDoQuadro> = {};
  for (const etapa of resposta?.etapas ?? []) {
    colunas[etapa.stage_id] = {
      stage_id: etapa.stage_id,
      total: numero(etapa.total) ?? 0,
      carregados: offset + (naPagina.get(etapa.stage_id) ?? 0),
      moedas: (etapa.moedas ?? []).map((m) => ({
        moeda: m.moeda,
        soma_cents: numero(m.soma_cents) ?? 0,
        com_valor: numero(m.com_valor) ?? 0,
        ponderado_cents: numero(m.ponderado_cents),
      })),
      primeira_posicao: numero(etapa.primeira_posicao),
      ultima_posicao: numero(etapa.ultima_posicao),
    };
  }
  return colunas;
}

export function resumoDaResposta(
  resposta: RespostaDoBancoDoQuadro | null | undefined,
): ResumoDoFunilNoBanco | null {
  const r = resposta?.resumo;
  if (!r) return null;
  const porEtapa: Record<string, number> = {};
  for (const [etapa, n] of Object.entries(r.abertos_por_etapa ?? {}))
    porEtapa[etapa] = numero(n) ?? 0;
  return {
    abertos: numero(r.abertos) ?? 0,
    sem_valor: numero(r.sem_valor) ?? 0,
    parados: numero(r.parados) ?? 0,
    abertos_por_etapa: porEtapa,
  };
}

/**
 * As opções da barra, na ORDEM que a barra usava: etiquetas na ordem padrão do
 * `sort()` (a de `tagOptions`) e motivos em ordem pt-BR (a de `motivosPerdidos`).
 */
export function opcoesDaResposta(
  resposta: RespostaDoBancoDoQuadro | null | undefined,
): OpcoesDoQuadro | null {
  const o = resposta?.opcoes;
  if (!o) return null;
  return {
    etiquetas: [...new Set(o.etiquetas ?? [])].sort(),
    motivos: [...new Set(o.motivos ?? [])].sort((a, b) => a.localeCompare(b, "pt-BR")),
  };
}

// ─── O cabeçalho da coluna ─────────────────────────────────────────────────

/** O que `StageColumn` desenha no cabeçalho, já somado por moeda. */
export interface TotaisDaColuna {
  totais: Map<string, number>;
  /** Quantos negócios com valor por moeda — decide qual moeda vem primeiro. */
  comValor: Map<string, number>;
  ponderados: Map<string, number> | null;
}

/**
 * As moedas que o banco somou, na régua da coluna: moeda nula é a
 * `MOEDA_PADRAO` (e soma junto com ela), e moeda sem nenhum negócio com valor
 * não entra (`somaPorMoeda` pula o valor nulo).
 */
export function totaisDaColuna(coluna: Pick<ColunaDoQuadro, "moedas">): TotaisDaColuna {
  const totais = new Map<string, number>();
  const comValor = new Map<string, number>();
  let ponderados: Map<string, number> | null = null;
  for (const m of coluna.moedas) {
    if (m.com_valor <= 0) continue;
    const moeda = m.moeda ?? MOEDA_PADRAO;
    totais.set(moeda, (totais.get(moeda) ?? 0) + m.soma_cents);
    comValor.set(moeda, (comValor.get(moeda) ?? 0) + m.com_valor);
    if (m.ponderado_cents !== null) {
      ponderados ??= new Map();
      ponderados.set(moeda, (ponderados.get(moeda) ?? 0) + m.ponderado_cents);
    }
  }
  return { totais, comValor, ponderados };
}

/** A soma das colunas: o "N negócios · R$ X" da faixa. */
export function totaisDoQuadro(colunas: Record<string, ColunaDoQuadro>): {
  quantos: number;
  totais: Map<string, number>;
} {
  let quantos = 0;
  const totais = new Map<string, number>();
  for (const coluna of Object.values(colunas)) {
    quantos += coluna.total;
    for (const [moeda, cents] of totaisDaColuna(coluna).totais) {
      totais.set(moeda, (totais.get(moeda) ?? 0) + cents);
    }
  }
  return { quantos, totais };
}

// ─── O "Carregar mais" ──────────────────────────────────────────────────────

/** Os campos que o quadro por etapa acrescenta ao `BoardData`. */
export interface QuadroPorEtapa {
  pipeline: unknown;
  stages: unknown[];
  leads: Lead[];
  colunas?: Record<string, ColunaDoQuadro>;
  assinatura?: string;
}

/**
 * Junta a página de UMA coluna ao quadro em cache. Card que já estava é trocado
 * pela versão nova (o servidor é mais recente); card novo entra; a coluna passa
 * a dizer o que o servidor contou. A página de outra pergunta (outro filtro)
 * não entra: ela responderia a um quadro que a tela já não mostra.
 */
export function juntaPaginaDaEtapa<T extends QuadroPorEtapa>(
  atual: T,
  pagina: QuadroPorEtapa,
  stageId: string,
): T {
  if (atual.assinatura !== pagina.assinatura) return atual;
  const coluna = pagina.colunas?.[stageId];
  if (!coluna) return atual;
  const novos = new Map(pagina.leads.map((l) => [l.id, l]));
  const leads = atual.leads.map((l) => novos.get(l.id) ?? l);
  for (const lead of pagina.leads) {
    if (!atual.leads.some((l) => l.id === lead.id)) leads.push(lead);
  }
  return {
    ...atual,
    leads,
    colunas: { ...(atual.colunas ?? {}), [stageId]: coluna },
  };
}

/**
 * Quantos cards cada coluna mantém no próximo refetch: as que já carregaram
 * mais que uma página pedem o que têm (até `CARDS_CARREGADOS_MAX`).
 */
export function limitesDasColunas(
  colunas: Record<string, ColunaDoQuadro> | undefined,
): Record<string, number> {
  const limites: Record<string, number> = {};
  for (const coluna of Object.values(colunas ?? {})) {
    if (coluna.carregados > CARDS_POR_ETAPA) {
      limites[coluna.stage_id] = Math.min(coluna.carregados, CARDS_CARREGADOS_MAX);
    }
  }
  return limites;
}

/** `?mais=<etapa>:<n>` repetido — o inverso de `limitesDasColunas` na URL. */
export function limitesDaUrl(valores: readonly string[]): Record<string, number> {
  const limites: Record<string, number> = {};
  for (const valor of valores) {
    const [etapa, n] = valor.split(":");
    if (!etapa || !UUID.test(etapa) || !n || !/^\d+$/.test(n)) continue;
    const quantos = Number(n);
    if (quantos > 0) limites[etapa] = Math.min(quantos, CARDS_CARREGADOS_MAX);
  }
  return limites;
}

/**
 * O arrasto entre colunas, no cache, antes do servidor responder: o total e o
 * `carregados` de cada lado andam um card. Sem isto o cabeçalho ficaria
 * atrasado até o refetch, e o "Carregar mais" da coluna de origem pularia um
 * card (o `offset` contaria o que saiu). As somas esperam o refetch, que vem
 * logo em seguida (`onSettled` do arrasto).
 */
export function moveNasColunas(
  colunas: Record<string, ColunaDoQuadro> | undefined,
  de: string,
  para: string,
): Record<string, ColunaDoQuadro> | undefined {
  if (!colunas || de === para) return colunas;
  const origem = colunas[de];
  const destino = colunas[para];
  return {
    ...colunas,
    ...(origem
      ? {
          [de]: {
            ...origem,
            total: Math.max(origem.total - 1, 0),
            carregados: Math.max(origem.carregados - 1, 0),
          },
        }
      : {}),
    ...(destino
      ? { [para]: { ...destino, total: destino.total + 1, carregados: destino.carregados + 1 } }
      : {}),
  };
}
