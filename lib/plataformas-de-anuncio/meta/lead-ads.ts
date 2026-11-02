/**
 * Meta Lead Ads: o formulário instantâneo vira lead do CRM (Nautilus, Bloco 5.3).
 *
 * O caminho:
 * 1. a Meta avisa no webhook do app da instalação (`leadgen`, objeto `page`) que
 *    um formulário foi enviado: só ids (lead, página, formulário, anúncio);
 * 2. a página aponta para UMA fonte de captação (`webhook_sources.meta_page_id`,
 *    migration 9919), que diz a empresa, o funil, a etapa e as opções;
 * 3. o lead é lido na Graph com a conexão da Meta que a empresa já tem
 *    (`ad_platform_connections`, a mesma do envio de conversões);
 * 4. as respostas entram pela MESMA captação dos outros formulários (a rota do
 *    webhook de entrada), assinadas com o segredo da fonte: contato, negócio,
 *    duplicidade, histórico de captação e o toque `lead_ads`, sem caminho paralelo.
 *
 * Este arquivo só lê e monta. Quem chama é `app/api/v1/webhooks/meta-lead-ads`.
 */
import { logger } from "@/lib/logger";

import type { ResultadoDeLeitura } from "../types";
import { classificarErroGraph, montarUrl } from "./insights";

const TEMPO_LIMITE_MS = 20_000;

/** Os campos do lead que a captação usa. */
const CAMPOS =
  "id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,platform,is_organic";

/** O aviso do webhook: só ids. */
export interface AvisoDeLead {
  leadgenId: string;
  pageId: string;
  formId: string | null;
  adId: string | null;
}

const id = (v: unknown): string | null =>
  typeof v === "string" && /^[0-9]{1,30}$/.test(v.trim())
    ? v.trim()
    : typeof v === "number" && Number.isSafeInteger(v)
      ? String(v)
      : null;
const texto = (v: unknown, max = 500): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, max) : null;

/** Os avisos `leadgen` de um corpo do webhook. O resto (outros campos da página) é ignorado. */
export function avisosDeLead(corpo: unknown): AvisoDeLead[] {
  if (!corpo || typeof corpo !== "object") return [];
  const { object, entry } = corpo as { object?: unknown; entry?: unknown };
  if (object !== "page" || !Array.isArray(entry)) return [];
  const avisos: AvisoDeLead[] = [];
  for (const e of entry) {
    const changes = (e as { changes?: unknown })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const c of changes) {
      const { field, value } = (c ?? {}) as { field?: unknown; value?: Record<string, unknown> };
      if (field !== "leadgen" || !value || typeof value !== "object") continue;
      const leadgenId = id(value.leadgen_id);
      const pageId = id(value.page_id) ?? id((e as { id?: unknown }).id);
      if (!leadgenId || !pageId) continue;
      avisos.push({ leadgenId, pageId, formId: id(value.form_id), adId: id(value.ad_id) });
    }
  }
  return avisos;
}

/** O lead como a Graph devolve, só o que se pediu. */
export interface LeadDaMeta {
  id: string;
  created_time?: string;
  field_data?: Array<{ name?: string; values?: unknown[] }>;
  ad_id?: string;
  ad_name?: string;
  adset_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  form_id?: string;
  platform?: string;
  is_organic?: boolean;
}

interface ErroGraph {
  error?: { code?: number; message?: string };
}

/** Lê o lead na Graph. O token vai no cabeçalho, nunca na URL. */
export async function lerLeadDaMeta(
  token: string,
  leadgenId: string,
): Promise<ResultadoDeLeitura<LeadDaMeta>> {
  const url = montarUrl(encodeURIComponent(leadgenId), { fields: CAMPOS });
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch (erro) {
    return { ok: false, falha: "transitorio", detalhe: erro instanceof Error ? erro.message : "falha de rede" };
  }
  const corpo = await resposta.text().catch(() => "");
  if (!resposta.ok) {
    let codigo: number | null = null;
    let mensagem = corpo.slice(0, 400);
    try {
      const json = JSON.parse(corpo) as ErroGraph;
      if (typeof json.error?.code === "number") codigo = json.error.code;
      if (json.error?.message) mensagem = json.error.message;
    } catch {
      // Corpo não-JSON num erro é gateway no meio. Fica o texto cru.
    }
    const falha = classificarErroGraph(resposta.status, codigo);
    logger.warn("[ads.meta.lead-ads] leitura do lead recusada", {
      leadgen_id: leadgenId,
      status: resposta.status,
      codigo,
      falha,
    });
    return { ok: false, falha, detalhe: mensagem };
  }
  try {
    const json = JSON.parse(corpo) as LeadDaMeta;
    if (!json || typeof json !== "object") throw new Error("vazio");
    return { ok: true, dados: { ...json, id: json.id ?? leadgenId } };
  } catch {
    return { ok: false, falha: "transitorio", detalhe: "resposta ilegível da plataforma" };
  }
}

/** Os nomes de campo padrão do formulário instantâneo que viram nome, telefone e e-mail. */
const CAMPO_DE_NOME = ["full_name", "nome_completo", "name", "nome"];
const CAMPO_DE_TELEFONE = ["phone_number", "telefone", "phone", "whatsapp", "celular"];
const CAMPO_DE_EMAIL = ["email", "e-mail"];

/**
 * O corpo que a captação recebe: nome, telefone e e-mail; cada pergunta do
 * formulário com o nome dela (vira campo do negócio); e a origem (anúncio,
 * conjunto, campanha, formulário e o próprio lead), que vai para a origem do
 * contato e do negócio e vira o toque `lead_ads`. O `external_id` é o id do
 * lead: a Meta reenvia o mesmo aviso, e a captação devolve o negócio já criado.
 */
export function corpoDaCaptacao(lead: LeadDaMeta, pageId: string): Record<string, string> {
  const respostas = new Map<string, string>();
  for (const campo of lead.field_data ?? []) {
    const nome = texto(campo?.name, 100);
    if (!nome) continue;
    const valores = (Array.isArray(campo.values) ? campo.values : [])
      .map((v) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : ""))
      .filter(Boolean);
    if (valores.length > 0) respostas.set(nome, valores.join(", ").slice(0, 1000));
  }
  const tirar = (nomes: string[]): string | null => {
    for (const nome of nomes) {
      const achado = [...respostas.keys()].find((k) => k.toLowerCase() === nome);
      if (achado) {
        const valor = respostas.get(achado)!;
        respostas.delete(achado);
        return valor;
      }
    }
    return null;
  };
  let nome = tirar(CAMPO_DE_NOME);
  if (!nome) {
    const primeiro = tirar(["first_name"]);
    const ultimo = tirar(["last_name"]);
    nome = [primeiro, ultimo].filter(Boolean).join(" ") || null;
  }
  const telefone = tirar(CAMPO_DE_TELEFONE);
  const email = tirar(CAMPO_DE_EMAIL);

  const corpo: Record<string, string> = { external_id: `meta_lead:${lead.id}` };
  if (nome) corpo.nome = nome;
  if (telefone) corpo.telefone = telefone;
  if (email) corpo.email = email;
  for (const [pergunta, resposta] of respostas) corpo[pergunta] = resposta;

  const origem: Record<string, string | null> = {
    meta_leadgen_id: lead.id,
    meta_page_id: pageId,
    meta_form_id: id(lead.form_id),
    lead_ads_criado_em:
      lead.created_time && !Number.isNaN(Date.parse(lead.created_time))
        ? new Date(lead.created_time).toISOString()
        : null,
    lead_ads_plataforma: texto(lead.platform, 20),
    ad_id: id(lead.ad_id),
    ad_name: texto(lead.ad_name, 300),
    adset_id: id(lead.adset_id),
    adset_name: texto(lead.adset_name, 300),
    campaign_id: id(lead.campaign_id),
    campaign_name: texto(lead.campaign_name, 300),
  };
  for (const [chave, valor] of Object.entries(origem)) if (valor) corpo[chave] = valor;
  return corpo;
}
