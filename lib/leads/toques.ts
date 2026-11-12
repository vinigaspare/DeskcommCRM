/**
 * Toques: cada chegada do contato (Nautilus, Bloco 5.2 do pós-virada).
 *
 * Até aqui o contato guardava só o PRIMEIRO toque (`source_metadata`, guardado
 * por `fn_estampar_atribuicao_de_anuncio`) e o negócio copiava do contato. Quem
 * voltava por outra campanha abria negócio novo com a origem velha. Agora cada
 * chegada vira uma linha de `contact_touches` (migration 9918): o primeiro e o
 * último toque são a primeira e a última linha, e o negócio guarda o toque que
 * o originou (gatilho no banco, na criação do negócio).
 *
 * Este arquivo é a parte AGNÓSTICA, como `atribuicao-de-anuncio.ts`: o formato
 * do toque e a gravação. Quem sabe ler o payload continua sendo o transporte.
 * A gravação é idempotente por `chave` (o mesmo clique reenviado não duplica) e
 * nunca derruba a entrada: perder o toque é ruim, perder a mensagem ou o lead é
 * pior.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import type { AtribuicaoDeAnuncio } from "./atribuicao-de-anuncio";

export const CANAIS_DO_TOQUE = [
  "anuncio_whatsapp",
  "site",
  "formulario",
  "pagina_de_captura",
  "link_rastreavel",
  "lead_ads",
  "manual",
] as const;
export type CanalDoToque = (typeof CANAIS_DO_TOQUE)[number];

export const PLATAFORMAS_DO_TOQUE = [
  "meta_ads",
  "google_ads",
  "tiktok_ads",
  "microsoft_ads",
  "linkedin_ads",
] as const;
export type PlataformaDoToque = (typeof PLATAFORMAS_DO_TOQUE)[number];

const UTMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id"] as const;
/** Os identificadores que um toque guarda, na ordem em que um deles vira "o clique". */
const CLIQUES = ["ctwa_clid", "gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid", "li_fat_id"] as const;
const DO_NAVEGADOR = ["fbc", "fbp", "ttp"] as const;

export interface Toque {
  canal: CanalDoToque;
  plataforma?: PlataformaDoToque | null;
  /** ISO. Sem data, vale a hora da gravação. */
  ocorridoEm?: string | null;
  utm?: Record<string, string>;
  campanha?: { id?: string | null; nome?: string | null };
  conjunto?: { id?: string | null; nome?: string | null };
  anuncio?: { id?: string | null; nome?: string | null };
  /** Todos os identificadores de clique e do navegador que vieram junto. */
  identificadores?: Record<string, string>;
  paginaDeEntrada?: string | null;
  siteDeOrigem?: string | null;
  eventId?: string | null;
  /** De onde o registro veio no CRM (fonte de webhook, link, formulário da Meta). */
  referencia?: string | null;
  /** Idempotência por contato. Sem chave, cada gravação é um toque novo. */
  chave?: string | null;
}

function texto(v: unknown, max = 300): string | null {
  if (typeof v === "number") return String(v);
  return typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, max) : null;
}

/** Só UTMs conhecidas, sem macro não resolvida (`{campaignid}`). */
export function utmsDe(fonte: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const chave of UTMS) {
    const v = texto(fonte[chave], 200);
    if (v && !/[{}<>]/.test(v)) out[chave] = v;
  }
  return out;
}

/** Os identificadores de clique e do navegador presentes, em formato seguro. */
export function identificadoresDe(fonte: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const chave of [...CLIQUES, ...DO_NAVEGADOR]) {
    const v = texto(fonte[chave], 512);
    if (v && /^[A-Za-z0-9._~-]+$/.test(v)) out[chave] = v;
  }
  return out;
}

export const UTM_PAGA = /^(cpc|ppc|paid|paid[_-]?social|paidsocial|ads?|cpm|display|social[_-]?paid)$/i;

/**
 * A plataforma pelo clique; sem clique, pela UTM de mídia paga
 * (`utm_source=facebook&utm_medium=cpc`). Sem nenhum dos dois, `null`: tráfego
 * orgânico ou direto não é de plataforma nenhuma.
 */
export function plataformaDe(
  identificadores: Record<string, string>,
  utm: Record<string, string> = {},
): PlataformaDoToque | null {
  if (identificadores.ctwa_clid || identificadores.fbclid || identificadores.fbc) return "meta_ads";
  if (identificadores.gclid || identificadores.gbraid || identificadores.wbraid) return "google_ads";
  if (identificadores.ttclid) return "tiktok_ads";
  if (identificadores.msclkid) return "microsoft_ads";
  if (identificadores.li_fat_id) return "linkedin_ads";
  const fonte = (utm.utm_source ?? "").toLowerCase();
  if (!UTM_PAGA.test(utm.utm_medium ?? "")) return null;
  if (/^(facebook|fb|instagram|ig|meta)$/.test(fonte)) return "meta_ads";
  if (/^(google|adwords|youtube)$/.test(fonte)) return "google_ads";
  if (/^tiktok$/.test(fonte)) return "tiktok_ads";
  if (/^(bing|microsoft)$/.test(fonte)) return "microsoft_ads";
  if (/^linkedin$/.test(fonte)) return "linkedin_ads";
  return null;
}

function primeiroClique(identificadores: Record<string, string>): string | null {
  for (const chave of CLIQUES) if (identificadores[chave]) return identificadores[chave]!;
  return null;
}

/**
 * O toque de uma atribuição de anúncio já extraída pelo transporte: o clique do
 * anúncio de WhatsApp (`ctwa_clid` no `sourceId`), o clique do Google casado pelo
 * token, o clique de formulário.
 */
export function toqueDaAtribuicao(
  atribuicao: AtribuicaoDeAnuncio,
  canal: CanalDoToque,
  extra: Partial<Toque> = {},
): Toque {
  const bruto = atribuicao.bruto ?? {};
  const ids = identificadoresDe(bruto);
  const doGoogle =
    bruto.click_identifiers && typeof bruto.click_identifiers === "object"
      ? identificadoresDe(bruto.click_identifiers as Record<string, unknown>)
      : {};
  Object.assign(ids, doGoogle);
  if (atribuicao.identidadeDoNavegador?.fbc) ids.fbc = atribuicao.identidadeDoNavegador.fbc;
  if (atribuicao.identidadeDoNavegador?.fbp) ids.fbp = atribuicao.identidadeDoNavegador.fbp;
  if (canal === "anuncio_whatsapp" && atribuicao.sourceId && atribuicao.plataforma === "meta_ads")
    ids.ctwa_clid = atribuicao.sourceId;
  const utm = { ...utmsDe(bruto), ...(atribuicao.utm ?? {}) };
  return {
    canal,
    plataforma: atribuicao.plataforma,
    utm,
    anuncio: { id: atribuicao.adId, nome: atribuicao.titulo },
    identificadores: ids,
    ...extra,
  };
}

/**
 * O toque do envio de formulário: as UTMs e os cliques que o formulário mandou
 * (o último toque do site, quando o script v2 preencheu), a página de entrada e
 * o `event_id`.
 */
export function toqueDoFormulario(
  metadata: Record<string, string>,
  referencia: string | null,
): Toque {
  const identificadores = identificadoresDe(metadata);
  const utm = utmsDe(metadata);
  const eventId = texto(metadata.event_id, 100);
  const leadgen = texto(metadata.meta_leadgen_id, 40);
  if (leadgen) {
    // Formulário instantâneo da Meta (Bloco 5.3): o toque tem a hora do envio
    // na Meta e a campanha, o conjunto e o anúncio com nome.
    return {
      canal: "lead_ads",
      plataforma: "meta_ads",
      ocorridoEm: texto(metadata.lead_ads_criado_em, 40),
      utm,
      campanha: { id: texto(metadata.campaign_id), nome: texto(metadata.campaign_name) },
      conjunto: { id: texto(metadata.adset_id), nome: texto(metadata.adset_name) },
      anuncio: { id: texto(metadata.ad_id), nome: texto(metadata.ad_name) },
      identificadores: { ...identificadores, meta_leadgen_id: leadgen },
      referencia,
      chave: `lead_ads:${leadgen}`,
    };
  }
  return {
    canal: "formulario",
    plataforma: plataformaDe(identificadores, utm),
    utm,
    campanha: { id: texto(metadata.campaign_id) },
    conjunto: { id: texto(metadata.adset_id) },
    anuncio: { id: texto(metadata.ad_id) },
    identificadores,
    paginaDeEntrada: texto(metadata.pagina_de_entrada),
    siteDeOrigem: texto(metadata.site_de_origem, 253),
    eventId,
    referencia,
    chave: eventId ? `formulario:${eventId}` : null,
  };
}

/**
 * O toque sem nenhum identificador de clique nem do navegador, com a plataforma
 * deduzida só da UTM. É o toque de um envio que não pode falar pelo contato (o
 * envio sem assinatura sobre contato que já existia): ele registra que o
 * formulário chegou, e não leva clique de ninguém para as plataformas.
 */
export function toqueSemIdentificadoresDeClique(toque: Toque): Toque {
  return { ...toque, identificadores: {}, plataforma: plataformaDe({}, toque.utm ?? {}) };
}

/**
 * Os toques que o script v2 guardou no navegador (`nautilus_toques`): o
 * primeiro e o último, cada um com a hora da visita. JSON inválido, versão
 * desconhecida ou toque sem data não vira nada; o envio segue assim mesmo.
 */
export function toquesDoSite(json: string | null | undefined): Toque[] {
  if (!json || json.length > 8000) return [];
  let lido: unknown;
  try {
    lido = JSON.parse(json);
  } catch {
    return [];
  }
  if (!lido || typeof lido !== "object") return [];
  const { v, primeiro, ultimo } = lido as Record<string, unknown>;
  if (v !== 2) return [];
  const toques: Toque[] = [];
  const vistos = new Set<string>();
  for (const bruto of [primeiro, ultimo]) {
    if (!bruto || typeof bruto !== "object") continue;
    const t = bruto as Record<string, unknown>;
    const em = texto(t.em, 40);
    if (!em || Number.isNaN(Date.parse(em))) continue;
    const quando = new Date(em).toISOString();
    if (vistos.has(quando)) continue;
    vistos.add(quando);
    const identificadores = identificadoresDe(t);
    const utm = utmsDe(t);
    toques.push({
      canal: "site",
      plataforma: plataformaDe(identificadores, utm),
      ocorridoEm: quando,
      utm,
      identificadores,
      paginaDeEntrada: texto(t.pagina_de_entrada),
      siteDeOrigem: texto(t.site_de_origem, 253),
      chave: `site:${quando}`,
    });
  }
  return toques;
}

/** A linha de `contact_touches` de um toque. Pura, para teste. */
export function linhaDoToque(organizationId: string, contactId: string, toque: Toque) {
  const ids = toque.identificadores ?? {};
  const utm = toque.utm ?? {};
  return {
    organization_id: organizationId,
    contact_id: contactId,
    ...(toque.ocorridoEm ? { ocorrido_em: toque.ocorridoEm } : {}),
    canal: toque.canal,
    plataforma: toque.plataforma ?? plataformaDe(ids, utm),
    utm_source: utm.utm_source ?? null,
    utm_medium: utm.utm_medium ?? null,
    utm_campaign: utm.utm_campaign ?? null,
    utm_term: utm.utm_term ?? null,
    utm_content: utm.utm_content ?? null,
    utm_id: utm.utm_id ?? null,
    campanha_id: texto(toque.campanha?.id),
    campanha_nome: texto(toque.campanha?.nome),
    conjunto_id: texto(toque.conjunto?.id),
    conjunto_nome: texto(toque.conjunto?.nome),
    anuncio_id: texto(toque.anuncio?.id),
    anuncio_nome: texto(toque.anuncio?.nome),
    clique: primeiroClique(ids),
    identificadores: ids,
    pagina_de_entrada: texto(toque.paginaDeEntrada),
    site_de_origem: texto(toque.siteDeOrigem, 253),
    event_id: texto(toque.eventId, 100),
    referencia: texto(toque.referencia, 200),
    ...(toque.chave ? { chave: toque.chave.slice(0, 300) } : {}),
  };
}

/**
 * Grava os toques do contato, na ordem dada (o mais antigo primeiro, para o
 * negócio que nasce em seguida pegar o mais recente). Falha fica no log.
 */
export async function registrarToques(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
  toques: Toque[],
): Promise<void> {
  for (const toque of toques) {
    try {
      const { error } = await admin
        .from("contact_touches")
        .upsert(linhaDoToque(organizationId, contactId, toque), {
          onConflict: "organization_id,contact_id,chave",
          ignoreDuplicates: true,
        });
      if (error) {
        logger.error("[toques] gravação falhou (a entrada segue)", {
          organizationId,
          contactId,
          canal: toque.canal,
          codigo: error.code,
          detalhe: error.message.slice(0, 200),
        });
      }
    } catch (erro) {
      logger.error("[toques] gravação falhou (a entrada segue)", {
        organizationId,
        contactId,
        canal: toque.canal,
        detalhe: erro instanceof Error ? erro.message.slice(0, 200) : String(erro).slice(0, 200),
      });
    }
  }
}

export function registrarToque(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
  toque: Toque,
): Promise<void> {
  return registrarToques(admin, organizationId, contactId, [toque]);
}

/** Um toque como a ficha o mostra. */
export interface ToqueDaFicha {
  id: string;
  ocorrido_em: string;
  canal: CanalDoToque;
  plataforma: PlataformaDoToque | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  campanha_nome: string | null;
  conjunto_nome: string | null;
  anuncio_nome: string | null;
  anuncio_id: string | null;
  clique: string | null;
  pagina_de_entrada: string | null;
  site_de_origem: string | null;
  /** Os negócios que este toque originou. */
  negocios: Array<{ id: string; title: string | null }>;
}

const COLUNAS_DA_FICHA =
  "id, ocorrido_em, canal, plataforma, utm_source, utm_medium, utm_campaign, utm_content, utm_term, campanha_nome, conjunto_nome, anuncio_nome, anuncio_id, clique, pagina_de_entrada, site_de_origem";

/** Os toques do contato, do mais recente ao mais antigo, com os negócios que cada um originou. */
export async function listarToquesDoContato(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
  limite = 100,
): Promise<ToqueDaFicha[]> {
  const { data, error } = await admin
    .from("contact_touches")
    .select(COLUNAS_DA_FICHA)
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .order("ocorrido_em", { ascending: false })
    .limit(limite);
  if (error) throw new Error("Não foi possível ler a origem do contato.");
  const toques = (data ?? []) as Array<Omit<ToqueDaFicha, "negocios">>;
  if (toques.length === 0) return [];
  const { data: leads, error: erroLeads } = await admin
    .from("crm_leads")
    .select("id, title, toque_de_origem_id")
    .eq("organization_id", organizationId)
    .in(
      "toque_de_origem_id",
      toques.map((t) => t.id),
    );
  if (erroLeads) throw new Error("Não foi possível ler a origem do contato.");
  const porToque = new Map<string, Array<{ id: string; title: string | null }>>();
  for (const l of (leads ?? []) as Array<{ id: string; title: string | null; toque_de_origem_id: string }>) {
    const lista = porToque.get(l.toque_de_origem_id) ?? [];
    lista.push({ id: l.id, title: l.title });
    porToque.set(l.toque_de_origem_id, lista);
  }
  return toques.map((t) => ({ ...t, negocios: porToque.get(t.id) ?? [] }));
}
