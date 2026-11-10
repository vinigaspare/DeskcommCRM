/**
 * A empresa tem acesso à página do Facebook que quer ligar?
 *
 * A página escolhe a empresa de cada formulário do Lead Ads (e a identidade das
 * vendas de clique-para-WhatsApp). A assinatura da Meta no aviso prova que o
 * aviso veio da Meta, não que a empresa que ligou a página é a dona dela. Por
 * isso, ao ligar uma página, o servidor pergunta à Graph, com a conexão da Meta
 * da PRÓPRIA empresa, quais páginas aquela conta administra (`me/accounts`), e
 * só liga se a página estiver lá.
 *
 * O token é o mesmo que o Lead Ads usa para ler o lead: a conexão de leitura
 * (custos) e, sem ela ou sem acesso por ela, a de conversões. Vai no cabeçalho,
 * nunca na URL. A paginação só segue endereço do próprio host da Graph.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import { lerCredencial } from "../credenciais";
import { lerCredencialDeLeitura } from "../credenciais-de-leitura";
import { hostDaGraphDeAnuncio } from "./graph-base";
import { montarUrl } from "./insights";

const TEMPO_LIMITE_MS = 15_000;
/** Teto de páginas da listagem: 10 × 100 = 1000 páginas administradas. */
const MAXIMO_DE_PAGINAS_DA_LISTA = 10;

export type PosseDaPagina =
  | { ok: true }
  | { ok: false; motivo: "sem_conexao_da_meta" | "sem_acesso_a_pagina" | "meta_nao_respondeu" };

type Buscar = (url: string, init: RequestInit) => Promise<Response>;

async function tokensDaEmpresa(admin: SupabaseClient, organizationId: string): Promise<string[]> {
  const tokens: string[] = [];
  const leitura = await lerCredencialDeLeitura(admin, organizationId, "meta_ads");
  if (leitura.ok) tokens.push(leitura.credencial.accessToken);
  const conversao = await lerCredencial(admin, organizationId, "meta_ads", { exigirAcaoDeVenda: false });
  if (conversao.ok && !tokens.includes(conversao.credencial.accessToken)) tokens.push(conversao.credencial.accessToken);
  return tokens;
}

/** `true`/`false` quando a Graph respondeu; `null` quando não deu para saber. */
async function tokenAdministraAPagina(token: string, pageId: string, buscar: Buscar): Promise<boolean | null> {
  const host = new URL(hostDaGraphDeAnuncio()).host;
  let url: string | null = montarUrl("me/accounts", { fields: "id", limit: "100" });
  for (let i = 0; url && i < MAXIMO_DE_PAGINAS_DA_LISTA; i++) {
    let resposta: Response;
    try {
      resposta = await buscar(url, {
        method: "GET",
        headers: { authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch {
      return null;
    }
    if (!resposta.ok) {
      logger.warn("[ads.meta.posse-da-pagina] a Graph recusou a lista de páginas", { status: resposta.status });
      return resposta.status >= 500 ? null : false;
    }
    const corpo = (await resposta.json().catch(() => null)) as {
      data?: Array<{ id?: unknown }>;
      paging?: { next?: unknown };
    } | null;
    if (!corpo) return null;
    if ((corpo.data ?? []).some((p) => String(p.id ?? "") === pageId)) return true;
    const proxima = typeof corpo.paging?.next === "string" ? corpo.paging.next : null;
    url = proxima && new URL(proxima).host === host ? proxima : null;
  }
  return false;
}

export async function empresaTemAcessoAPagina(
  admin: SupabaseClient,
  organizationId: string,
  pageId: string,
  buscar: Buscar = fetch,
): Promise<PosseDaPagina> {
  const tokens = await tokensDaEmpresa(admin, organizationId);
  if (tokens.length === 0) return { ok: false, motivo: "sem_conexao_da_meta" };
  let algumaRespondeu = false;
  for (const token of tokens) {
    const r = await tokenAdministraAPagina(token, pageId, buscar);
    if (r === true) return { ok: true };
    if (r === false) algumaRespondeu = true;
  }
  return { ok: false, motivo: algumaRespondeu ? "sem_acesso_a_pagina" : "meta_nao_respondeu" };
}

/** A frase de cada recusa, igual na rota e na tela. */
export const FRASE_DA_RECUSA_DA_PAGINA: Record<Exclude<PosseDaPagina, { ok: true }>["motivo"], string> = {
  sem_conexao_da_meta:
    "Conecte a conta da Meta desta empresa em Configurações › Conversões antes de ligar uma página do Facebook.",
  sem_acesso_a_pagina:
    "A conta da Meta conectada nesta empresa não administra esta página do Facebook. Confira o ID da página ou conecte a conta que a administra.",
  meta_nao_respondeu: "Não consegui confirmar a página com a Meta agora. Tente de novo em instantes.",
};
