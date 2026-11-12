/**
 * As regras de "Eventos para as plataformas" (Nautilus, Bloco 5 telas, 9922).
 *
 * Uma regra diz: quando ISTO acontece no CRM, mande ESTE evento para cada
 * plataforma ligada. Substitui as regras de etapa separadas da Meta (0524) e do
 * Google (0436), que migraram para `ad_event_rules` com a mesma chave do
 * livro-razão. A compra do negócio ganho e o lead enviado no clique do anúncio
 * de WhatsApp continuam com o caminho próprio (`envio.handler.ts` e
 * `clique-meta.handler.ts`): a tela os mostra como regras fixas.
 *
 * Qual plataforma recebe é decidido pela ORIGEM do contato, como sempre: quem
 * veio da Meta vai para a Meta, quem veio do Google vai para o Google. Por isso
 * uma regra só ocupa UMA linha no livro-razão por negócio, qualquer que seja a
 * plataforma.
 *
 * O vocabulário mora aqui, uma vez; os CHECKs da tabela repetem a lista.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { EVENTOS_DA_META } from "./regras-meta";

export const GATILHOS = [
  "novo_negocio",
  "primeira_resposta",
  "etapa",
  "agendamento_marcado",
  "compareceu",
  "ganho",
  "perdido",
  "etiqueta",
  "automacao",
] as const;
export type Gatilho = (typeof GATILHOS)[number];

/** O texto da tela para cada gatilho (chave do dicionário). */
export const ROTULO_DO_GATILHO: Record<Gatilho, string> = {
  novo_negocio: "Um contato novo chegou",
  primeira_resposta: "A empresa respondeu pela primeira vez",
  etapa: "O negócio entrou numa etapa",
  agendamento_marcado: "Um agendamento foi marcado",
  compareceu: "O cliente compareceu",
  ganho: "O negócio foi ganho",
  perdido: "O negócio foi perdido",
  etiqueta: "Uma etiqueta foi aplicada",
  automacao: "Uma automação pediu",
};

/** O evento que a ação de automação "Mandar evento para as plataformas" emite. */
export const EVENTO_DA_AUTOMACAO = "ad_event_rule.requested";

/**
 * O pedido que o vigia da primeira resposta emite (`primeira-resposta.ts`).
 * `message.sent` é evento de registro e nasce concluído: nenhum consumidor o vê.
 */
export const EVENTO_DA_PRIMEIRA_RESPOSTA = "ad_event_rule.first_reply";

/** O evento do `event_log` que cada gatilho escuta. */
export const EVENTOS_DO_GATILHO: Record<Gatilho, readonly string[]> = {
  novo_negocio: ["lead.created"],
  primeira_resposta: [EVENTO_DA_PRIMEIRA_RESPOSTA],
  etapa: ["lead.stage_changed"],
  agendamento_marcado: ["appointment.created"],
  compareceu: ["appointment.completed"],
  ganho: ["lead.won"],
  perdido: ["lead.lost"],
  etiqueta: ["lead.tag_added", "contact.tag_added"],
  automacao: [EVENTO_DA_AUTOMACAO],
};

/** O gatilho de cada evento do `event_log` (um evento pode servir a um gatilho só). */
export function gatilhoDoEvento(eventType: string): Gatilho | null {
  for (const g of GATILHOS) if (EVENTOS_DO_GATILHO[g].includes(eventType)) return g;
  return null;
}

export const CANAIS = ["todos", "whatsapp", "outros"] as const;
export type CanalDaRegra = (typeof CANAIS)[number];
export const ROTULO_DO_CANAL: Record<CanalDaRegra, string> = {
  todos: "Todos os canais",
  whatsapp: "Só quem chegou pelo WhatsApp",
  outros: "Só quem chegou por fora do WhatsApp",
};

export const MODOS_DE_VALOR = ["nenhum", "fixo", "negocio"] as const;
export type ModoDeValor = (typeof MODOS_DE_VALOR)[number];
export const ROTULO_DO_VALOR: Record<ModoDeValor, string> = {
  nenhum: "Sem valor",
  fixo: "Um valor fixo",
  negocio: "O valor do negócio",
};

/**
 * Os eventos padrão da Meta oferecidos na tela. Os da lista de conversa
 * (`EVENTOS_DA_META`) valem para quem veio do anúncio de WhatsApp e para quem
 * veio do site; os outros, só para quem veio do site ou de formulário: a Meta
 * recusa evento fora da lista de conversa quando a origem é o clique do anúncio
 * de WhatsApp.
 */
export const EVENTOS_PADRAO_DA_META = [
  ...EVENTOS_DA_META.map((e) => ({ ...e, conversa: true })),
  { valor: "Lead", rotulo: "Lead (cadastro)", conversa: false },
  { valor: "Contact", rotulo: "Contato", conversa: false },
  { valor: "Schedule", rotulo: "Agendamento", conversa: false },
  { valor: "CompleteRegistration", rotulo: "Cadastro concluído", conversa: false },
  { valor: "SubmitApplication", rotulo: "Inscrição enviada", conversa: false },
  { valor: "Purchase", rotulo: "Compra", conversa: true },
] as const;

/** Os eventos que a Meta aceita quando a origem é o clique do anúncio de WhatsApp. */
export const EVENTOS_DA_META_NA_CONVERSA: readonly string[] = EVENTOS_PADRAO_DA_META.filter(
  (e) => e.conversa,
).map((e) => e.valor);

/** Os eventos padrão da Events API do TikTok oferecidos na tela. */
export const EVENTOS_PADRAO_DO_TIKTOK = [
  { valor: "Lead", rotulo: "Lead" },
  { valor: "Contact", rotulo: "Contato" },
  { valor: "SubmitForm", rotulo: "Formulário enviado" },
  { valor: "CompleteRegistration", rotulo: "Cadastro concluído" },
  { valor: "Schedule", rotulo: "Agendamento" },
  { valor: "Purchase", rotulo: "Compra" },
] as const;

/** Nome de evento aceito pelas plataformas: letra, depois letras, números ou `_`. */
export const PADRAO_DO_NOME_DE_EVENTO = /^[A-Za-z][A-Za-z0-9_]{0,49}$/;

const PADRAO_DA_CHAVE_NOVA = /^Regra:[0-9a-f-]{36}$/;

/** A chave do livro-razão de uma regra nova. */
export function chaveDaRegra(id: string): `Regra:${string}` {
  return `Regra:${id}`;
}

/** É uma chave de regra nova (`Regra:<uuid>`)? */
export function ehChaveDeRegra(nome: unknown): nome is `Regra:${string}` {
  return typeof nome === "string" && PADRAO_DA_CHAVE_NOVA.test(nome);
}

/** É uma chave que alguma regra desta tabela pode ter (nova ou migrada)? */
export function ehChaveDeRegraDeEvento(nome: unknown): nome is string {
  return (
    typeof nome === "string" &&
    (PADRAO_DA_CHAVE_NOVA.test(nome) ||
      /^(MetaEtapa|Etapa):[0-9a-f-]{36}$/.test(nome) ||
      nome === "QualifiedLead")
  );
}

export interface RegraDeEvento {
  id: string;
  nome: string;
  gatilho: Gatilho;
  etapaId: string | null;
  etiqueta: string | null;
  chave: string;
  canal: CanalDaRegra;
  modoDeValor: ModoDeValor;
  valorCentavos: number | null;
  moeda: string;
  meta: { ligada: boolean; evento: string | null };
  google: { ligada: boolean; acaoId: string | null; acaoNome: string | null };
  tiktok: { ligada: boolean; evento: string | null };
  ligada: boolean;
  configuradaEm: string;
}

interface Linha {
  id: string;
  name: string;
  trigger: string;
  stage_id: string | null;
  tag: string | null;
  event_name: string;
  channel: string;
  value_mode: string;
  value_cents: number | string | null;
  currency: string;
  meta_enabled: boolean;
  meta_event: string | null;
  google_enabled: boolean;
  google_action_id: string | null;
  google_action_label: string | null;
  tiktok_enabled: boolean;
  tiktok_event: string | null;
  enabled: boolean;
  configured_at: string;
}

const COLUNAS =
  "id, name, trigger, stage_id, tag, event_name, channel, value_mode, value_cents, currency, meta_enabled, meta_event, google_enabled, google_action_id, google_action_label, tiktok_enabled, tiktok_event, enabled, configured_at";

/** Linha com vocabulário fora da lista (versão futura, dado mexido à mão) não vira regra. */
export function paraRegra(l: Linha): RegraDeEvento | null {
  if (!(GATILHOS as readonly string[]).includes(l.trigger)) return null;
  return {
    id: l.id,
    nome: l.name,
    gatilho: l.trigger as Gatilho,
    etapaId: l.stage_id,
    etiqueta: l.tag,
    chave: l.event_name,
    canal: (CANAIS as readonly string[]).includes(l.channel) ? (l.channel as CanalDaRegra) : "todos",
    modoDeValor: (MODOS_DE_VALOR as readonly string[]).includes(l.value_mode)
      ? (l.value_mode as ModoDeValor)
      : "nenhum",
    valorCentavos: l.value_cents === null ? null : Number(l.value_cents),
    moeda: l.currency,
    meta: { ligada: l.meta_enabled, evento: l.meta_event },
    google: { ligada: l.google_enabled, acaoId: l.google_action_id, acaoNome: l.google_action_label },
    tiktok: { ligada: l.tiktok_enabled, evento: l.tiktok_event },
    ligada: l.enabled,
    configuradaEm: l.configured_at,
  };
}

/** Todas as regras da organização, para a tela. Lança em falha de leitura. */
export async function listarRegrasDeEvento(
  admin: SupabaseClient,
  organizationId: string,
): Promise<RegraDeEvento[]> {
  const { data, error } = await admin
    .from("ad_event_rules")
    .select(COLUNAS)
    .eq("organization_id", organizationId)
    .order("created_at");
  if (error) throw new Error("Não foi possível ler os eventos para as plataformas.");
  return ((data ?? []) as Linha[]).map(paraRegra).filter((r): r is RegraDeEvento => r !== null);
}

/** As regras LIGADAS de um gatilho. Lança em falha de leitura (o consumidor reagenda). */
export async function regrasDoGatilho(
  admin: SupabaseClient,
  organizationId: string,
  gatilho: Gatilho,
): Promise<RegraDeEvento[]> {
  const { data, error } = await admin
    .from("ad_event_rules")
    .select(COLUNAS)
    .eq("organization_id", organizationId)
    .eq("trigger", gatilho)
    .eq("enabled", true);
  if (error) throw new Error("Não foi possível ler as regras do gatilho.");
  return ((data ?? []) as Linha[]).map(paraRegra).filter((r): r is RegraDeEvento => r !== null);
}

/** A regra dona de uma chave do livro-razão, ou null. Lança em falha de leitura. */
export async function regraDaChave(
  admin: SupabaseClient,
  organizationId: string,
  chave: string,
): Promise<RegraDeEvento | null> {
  const { data, error } = await admin
    .from("ad_event_rules")
    .select(COLUNAS)
    .eq("organization_id", organizationId)
    .eq("event_name", chave)
    .maybeSingle();
  if (error) throw new Error("Não foi possível ler a regra.");
  return data ? paraRegra(data as Linha) : null;
}

export interface FatoDoGatilho {
  /** A etapa para onde o negócio foi (gatilho `etapa`). */
  etapaId?: string | null;
  /** As etiquetas que acabaram de entrar (gatilho `etiqueta`). */
  etiquetas?: readonly string[];
  /** A regra que a automação pediu (gatilho `automacao`). */
  regraId?: string | null;
}

export const normalizar = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/**
 * As regras que este fato dispara. Pura, para o teste julgar sem banco. A etapa
 * e a regra pedida pela automação casam pelo id; a etiqueta, sem diferença de
 * maiúscula nem acento, como a pessoa a lê na tela.
 */
export function regrasQueDisparam(
  regras: readonly RegraDeEvento[],
  gatilho: Gatilho,
  fato: FatoDoGatilho,
): RegraDeEvento[] {
  return regras.filter((r) => {
    if (!r.ligada || r.gatilho !== gatilho) return false;
    if (!r.meta.ligada && !r.google.ligada && !r.tiktok.ligada) return false;
    if (gatilho === "etapa") return Boolean(fato.etapaId) && r.etapaId === fato.etapaId;
    if (gatilho === "etiqueta") {
      const alvo = normalizar(r.etiqueta ?? "");
      return alvo !== "" && (fato.etiquetas ?? []).some((e) => normalizar(e) === alvo);
    }
    if (gatilho === "automacao") return Boolean(fato.regraId) && r.id === fato.regraId;
    return true;
  });
}

/**
 * O valor que a regra manda: `null` sem valor; o fixo da regra; ou o do
 * negócio (que pode faltar, e aí sai sem valor). Nunca zero: zero ensina ao
 * otimizador que a conversão não vale nada.
 */
export function valorDaRegra(
  regra: Pick<RegraDeEvento, "modoDeValor" | "valorCentavos" | "moeda">,
  negocio: { valorCentavos: number | null; moeda: string | null },
): { centavos: number; moeda: string } | null {
  if (regra.modoDeValor === "fixo" && regra.valorCentavos && regra.valorCentavos > 0)
    return { centavos: regra.valorCentavos, moeda: regra.moeda };
  if (regra.modoDeValor === "negocio" && negocio.valorCentavos && negocio.valorCentavos > 0)
    return { centavos: negocio.valorCentavos, moeda: negocio.moeda ?? regra.moeda };
  return null;
}

/** O corpo que a tela manda para criar ou mudar uma regra. */
export const regraDeEventoSchema = z
  .object({
    nome: z.string().trim().min(1).max(100),
    gatilho: z.enum(GATILHOS),
    etapa_id: z.uuid().nullable().optional(),
    etiqueta: z.string().trim().max(100).nullable().optional(),
    canal: z.enum(CANAIS).default("todos"),
    modo_de_valor: z.enum(MODOS_DE_VALOR).default("nenhum"),
    valor_centavos: z.number().int().positive().max(100_000_000_000).nullable().optional(),
    moeda: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{3}$/)
      .transform((m) => m.toUpperCase())
      .default("BRL"),
    meta: z.object({
      ligada: z.boolean(),
      evento: z.string().trim().regex(PADRAO_DO_NOME_DE_EVENTO).nullable(),
    }),
    google: z.object({
      ligada: z.boolean(),
      acao_id: z.string().trim().regex(/^[0-9]{1,32}$/).nullable(),
      acao_nome: z.string().trim().max(100).nullable().optional(),
    }),
    tiktok: z.object({
      ligada: z.boolean(),
      evento: z.string().trim().regex(PADRAO_DO_NOME_DE_EVENTO).nullable(),
    }),
    ligada: z.boolean().default(true),
  })
  .superRefine((r, ctx) => {
    const problema = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (r.gatilho === "etapa" && !r.etapa_id) problema("etapa_id", "Escolha a etapa.");
    if (r.gatilho === "etiqueta" && !r.etiqueta) problema("etiqueta", "Escreva a etiqueta.");
    if (r.modo_de_valor === "fixo" && !r.valor_centavos) problema("valor_centavos", "Informe o valor.");
    if (r.meta.ligada && !r.meta.evento) problema("meta", "Escolha o evento da Meta.");
    if (r.google.ligada && !r.google.acao_id) problema("google", "Escolha a ação de conversão do Google.");
    if (r.tiktok.ligada && !r.tiktok.evento) problema("tiktok", "Escolha o evento do TikTok.");
  });
export type RegraDeEventoEntrada = z.infer<typeof regraDeEventoSchema>;

/** A linha do banco para uma entrada validada. A chave nunca muda depois de criada. */
export function linhaDaEntrada(e: RegraDeEventoEntrada) {
  return {
    name: e.nome,
    trigger: e.gatilho,
    stage_id: e.gatilho === "etapa" ? (e.etapa_id ?? null) : null,
    tag: e.gatilho === "etiqueta" ? (e.etiqueta ?? null) : null,
    channel: e.canal,
    value_mode: e.modo_de_valor,
    value_cents: e.modo_de_valor === "fixo" ? (e.valor_centavos ?? null) : null,
    currency: e.moeda,
    meta_enabled: e.meta.ligada,
    meta_event: e.meta.evento,
    google_enabled: e.google.ligada,
    google_action_id: e.google.acao_id,
    google_action_label: e.google.acao_nome ?? null,
    tiktok_enabled: e.tiktok.ligada,
    tiktok_event: e.tiktok.evento,
    enabled: e.ligada,
  };
}
