/**
 * O USO DE UMA LIGAÇÃO NA OPENAI REALTIME — medido, somado e virado UMA linha
 * de `llm_calls` no fim da chamada. Puro: sem rede, sem banco, sem relógio.
 *
 * ═══ POR QUE ═══
 *
 * A sessão de voz é o gasto mais caro por minuto do produto e não deixava linha
 * nenhuma: a tela de Uso de IA mostrava zero para quem atende por telefone.
 *
 * ═══ O QUE É MEDIDO DE VERDADE ═══
 *
 * Cada `response.done` da Realtime API traz `response.usage` com os tokens
 * daquela resposta (entrada e saída, cada um com o detalhe texto/áudio/cache).
 * Esta soma é o uso REAL da sessão, vindo do provedor — nada estimado. A
 * duração da ligação vai em `latency_ms`, que é o "quanto tempo durou" desta
 * chamada (não é latência de resposta).
 *
 * ═══ O PREÇO (NAUTILUS 6.6) ═══
 *
 * Token de ÁUDIO é cobrado a uma tarifa própria, muito acima da de texto, e nem
 * `ai_pricing` nem `pricing.ts` têm modelo realtime: `computeCost` precificaria
 * o áudio como texto. Por isso a tarifa mora aqui, em `TARIFA_DA_VOZ`, com
 * áudio e texto separados, conferida em developers.openai.com/api/docs/pricing
 * em 03/11/2026. Era o que faltava para medir o custo por minuto que a P9 pede
 * antes de abrir a ligação da IA para cliente.
 *
 * Modelo fora da tabela (os `-preview`, que a página de preço não lista mais)
 * continua saindo com `cost_cents` NULO. Nulo, e não 0, porque é o nulo que DIZ
 * isso na tela: `getBudgetStatus` conta linha `ok` com `cost_cents` nulo como
 * `gasto_incompleto`, e o card de Orçamento avisa que o gasto medido é menor
 * que o real. Um 0 seria número com cara de medido.
 */
import type { ChamadaDeIa } from "@/lib/ai/usage/registrar-chamada";

/**
 * O `purpose` da sessão de voz em `llm_calls`.
 *
 * ⚠️ PENDENTE: ainda não é ponto de `lib/ai/pontos/registro.ts` — a tela de
 * Execuções o mostra cru até o ponto existir lá (com `registraEm: "llm_calls"`).
 */
export const PURPOSE_DA_VOZ = "voz_ao_vivo";

export interface UsoDaSessao {
  /** Quantos `response.done` trouxeram uso. */
  respostas: number;
  entrada: number;
  saida: number;
  entradaAudio: number;
  entradaTexto: number;
  entradaCache: number;
  /** Parte do cache que era áudio e que era texto, quando a OpenAI detalha. */
  entradaCacheAudio: number;
  entradaCacheTexto: number;
  saidaAudio: number;
  saidaTexto: number;
}

export function usoVazio(): UsoDaSessao {
  return {
    respostas: 0,
    entrada: 0,
    saida: 0,
    entradaAudio: 0,
    entradaTexto: 0,
    entradaCache: 0,
    entradaCacheAudio: 0,
    entradaCacheTexto: 0,
    saidaAudio: 0,
    saidaTexto: 0,
  };
}

/** Número finito e não negativo, ou 0 — o evento vem de fora e não é validado. */
function n(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Soma o `response.usage` de um `response.done` ao acumulado. Evento sem uso
 * (resposta cancelada antes de gerar, ou formato que mudou) não conta como
 * resposta medida — devolve o acumulado como estava.
 */
export function somarUsoDaResposta(acumulado: UsoDaSessao, usage: unknown): UsoDaSessao {
  if (usage === null || typeof usage !== "object") return acumulado;
  const u = usage as {
    input_tokens?: unknown;
    output_tokens?: unknown;
    input_token_details?: {
      audio_tokens?: unknown;
      text_tokens?: unknown;
      cached_tokens?: unknown;
      cached_tokens_details?: { audio_tokens?: unknown; text_tokens?: unknown };
    };
    output_token_details?: { audio_tokens?: unknown; text_tokens?: unknown };
  };
  return {
    respostas: acumulado.respostas + 1,
    entrada: acumulado.entrada + n(u.input_tokens),
    saida: acumulado.saida + n(u.output_tokens),
    entradaAudio: acumulado.entradaAudio + n(u.input_token_details?.audio_tokens),
    entradaTexto: acumulado.entradaTexto + n(u.input_token_details?.text_tokens),
    entradaCache: acumulado.entradaCache + n(u.input_token_details?.cached_tokens),
    entradaCacheAudio: acumulado.entradaCacheAudio + n(u.input_token_details?.cached_tokens_details?.audio_tokens),
    entradaCacheTexto: acumulado.entradaCacheTexto + n(u.input_token_details?.cached_tokens_details?.text_tokens),
    saidaAudio: acumulado.saidaAudio + n(u.output_token_details?.audio_tokens),
    saidaTexto: acumulado.saidaTexto + n(u.output_token_details?.text_tokens),
  };
}

/** Dólares por milhão de tokens. */
interface TarifaDaVoz {
  entradaAudio: number;
  entradaCacheAudio: number;
  saidaAudio: number;
  entradaTexto: number;
  entradaCacheTexto: number;
  saidaTexto: number;
}

/** developers.openai.com/api/docs/pricing, conferida em 03/11/2026. */
export const TARIFA_DA_VOZ: Readonly<Record<string, TarifaDaVoz>> = {
  "gpt-realtime": { entradaAudio: 32, entradaCacheAudio: 0.4, saidaAudio: 64, entradaTexto: 4, entradaCacheTexto: 0.4, saidaTexto: 16 },
  "gpt-realtime-mini": { entradaAudio: 10, entradaCacheAudio: 0.3, saidaAudio: 20, entradaTexto: 0.6, entradaCacheTexto: 0.06, saidaTexto: 2.4 },
  "gpt-realtime-2.1": { entradaAudio: 32, entradaCacheAudio: 0.4, saidaAudio: 64, entradaTexto: 4, entradaCacheTexto: 0.4, saidaTexto: 24 },
  "gpt-realtime-2.1-mini": { entradaAudio: 10, entradaCacheAudio: 0.3, saidaAudio: 20, entradaTexto: 0.6, entradaCacheTexto: 0.06, saidaTexto: 2.4 },
};

/**
 * Custo da sessão em CENTAVOS DE DÓLAR, fracionados (a unidade de
 * `llm_calls.cost_cents`). `null` para modelo sem tarifa conhecida.
 *
 * O cache sem detalhe (OpenAI que não mandou `cached_tokens_details`) é contado
 * como áudio em cache e descontado do áudio: é a leitura que menos erra numa
 * ligação, em que quase toda a entrada é áudio.
 */
export function custoDaSessaoEmCentavos(modelo: string, uso: UsoDaSessao): number | null {
  const t = TARIFA_DA_VOZ[modelo];
  if (!t) return null;
  const cacheDetalhadoAudio = uso.entradaCacheAudio ?? 0;
  const cacheTexto = uso.entradaCacheTexto ?? 0;
  const cacheSemDetalhe = Math.max(0, uso.entradaCache - cacheDetalhadoAudio - cacheTexto);
  const cacheAudio = cacheDetalhadoAudio + cacheSemDetalhe;
  const audio = Math.max(0, uso.entradaAudio - cacheAudio);
  const texto = Math.max(0, uso.entradaTexto - cacheTexto);
  const dolares =
    (audio * t.entradaAudio +
      cacheAudio * t.entradaCacheAudio +
      texto * t.entradaTexto +
      cacheTexto * t.entradaCacheTexto +
      uso.saidaAudio * t.saidaAudio +
      uso.saidaTexto * t.saidaTexto) /
    1_000_000;
  return dolares * 100;
}

/**
 * A linha da ligação. `erro` só quando a sessão nem abriu (handshake recusado
 * pela OpenAI — chave errada, sem saldo, modelo inexistente): é a falha que a
 * tela de Execuções precisa mostrar. Ligação que abriu e terminou é `ok`, com o
 * uso que houve.
 */
export function linhaDaLigacao(entrada: {
  organizationId: string;
  agentId: string | null;
  contactId: string | null;
  modelo: string;
  uso: UsoDaSessao;
  duracaoMs: number;
  erro: { message: string; status?: number } | null;
}): ChamadaDeIa {
  return {
    organization_id: entrada.organizationId,
    agent_id: entrada.agentId,
    contact_id: entrada.contactId,
    purpose: PURPOSE_DA_VOZ,
    provider: "openai",
    model: entrada.modelo,
    input_tokens: entrada.uso.entrada,
    output_tokens: entrada.uso.saida,
    // Ver o cabeçalho: modelo sem tarifa na tabela → nulo, nunca 0.
    cost_cents: custoDaSessaoEmCentavos(entrada.modelo, entrada.uso),
    latency_ms: entrada.duracaoMs,
    erro: entrada.erro,
  };
}
