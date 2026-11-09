/**
 * NAUTILUS: O CHAT DO SITE — o lado do visitante.
 *
 * O widget no site da empresa fala com a rota pública
 * `/api/v1/webhooks/site/[chave]`, e ela chama estas funções. A `chave` é o
 * `webhook_path_token` da sessão (pública: vai no código colado no site). O que
 * autoriza ler e escrever NUMA conversa é outro segredo, o do navegador do
 * visitante, criado quando ele preenche o formulário; aqui só se grava o hash.
 *
 * Do formulário em diante, o visitante é um contato como outro qualquer: a
 * mensagem entra na conversa do canal `site`, passa por `pos-entrada` (negócio,
 * demanda, agente) e a resposta da equipe ou da IA sai pelo `sendMessageHandler`
 * de sempre, que o adaptador do site confirma (`./adapter.ts`).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { aplicarEfeitosPosEntrada } from "@/lib/channels/pos-entrada";
import { CHANNEL_PROVIDER_SITE } from "@/lib/channels/capabilities";
import { encontrarContatoPorTelefoneComBloqueio } from "@/lib/channels/contato-por-telefone";
import { marcarConversaComMensagem } from "@/lib/channels/marcar-conversa";
import { normalizePhoneBR } from "@/lib/channels/phone-variants";
import { chatDoSiteParado, pararChatDoSite } from "@/lib/channels/site/parada";
import { encontrarContatoPorEmail } from "@/lib/contacts/conflito-unico";
import { logger } from "@/lib/logger";
import { ehPedidoDeOptOut } from "@/lib/opt-out/deteccao";
import { ehOperante } from "@/lib/organizacao/operante";

export const CANAL_DO_SITE = "site";

export interface ConfigDoSite {
  titulo: string;
  boasVindas: string;
  cor: string;
}

export const CONFIG_PADRAO: ConfigDoSite = {
  titulo: "Fale com a gente",
  boasVindas: "Oi! Deixe seu nome e WhatsApp e mande sua mensagem. A gente responde por aqui mesmo",
  cor: "#2563eb",
};

export const configDoSiteSchema = z.object({
  titulo: z.string().trim().min(1).max(60),
  boasVindas: z.string().trim().min(1).max(300),
  cor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export function lerConfigDoSite(metadata: unknown): ConfigDoSite {
  const bruto = (metadata as { site?: unknown } | null)?.site;
  const r = configDoSiteSchema.safeParse(bruto);
  return r.success ? r.data : CONFIG_PADRAO;
}

export const formularioSchema = z.object({
  nome: z.string().trim().min(1).max(120),
  telefone: z.string().trim().min(8).max(30),
  email: z.string().trim().email().max(200).optional().or(z.literal("")),
});

export const mensagemSchema = z.object({ texto: z.string().trim().min(1).max(4000) });

export function hashDoSegredo(segredo: string): string {
  return createHash("sha256").update(segredo).digest("hex");
}

export interface SessaoDoSite {
  id: string;
  organizationId: string;
  config: ConfigDoSite;
}

/** A sessão do chat do site pela chave pública, ou null (chave errada, arquivada, empresa parada). */
export async function sessaoPelaChave(admin: SupabaseClient, chave: string): Promise<SessaoDoSite | null> {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(chave)) return null;
  const { data } = await admin
    .from("channel_sessions")
    .select("id, organization_id, metadata, archived_at, organizations:organization_id(status)")
    .eq("provider", CHANNEL_PROVIDER_SITE)
    .eq("webhook_path_token", chave)
    .maybeSingle();
  const s = data as {
    id: string;
    organization_id: string;
    metadata: unknown;
    archived_at: string | null;
    organizations: { status: string | null } | null;
  } | null;
  if (!s || s.archived_at || !ehOperante(s.organizations?.status)) return null;
  return { id: s.id, organizationId: s.organization_id, config: lerConfigDoSite(s.metadata) };
}

export type AberturaDaConversa =
  | { ok: true; segredo: string; conversationId: string }
  | { ok: false; motivo: "telefone_invalido" | "contato_bloqueado" | "falha" };

/**
 * O formulário preenchido: acha o contato pelo telefone (ou pelo e-mail), cria
 * se não existir, abre a conversa do canal do site e devolve o segredo do
 * navegador. O telefone é o mesmo cadastro do WhatsApp: quem já conversou por
 * lá cai na mesma ficha.
 *
 * O formulário não prova a posse do telefone nem do e-mail. Por isso o visitante
 * que chega a uma ficha que JÁ EXISTIA fica marcado (`ficha_existente`,
 * migration 9949): ele só vê as mensagens criadas a partir do segredo dele, e o
 * pedido de parar que vier dele para só o chat do site (`./parada.ts`). A ficha
 * nascida aqui, deste visitante, segue como sempre. Os dois ramos (telefone e
 * e-mail) recusam a ficha bloqueada, a pessoal e a de chat do site parado.
 */
export async function abrirConversaDoVisitante(
  admin: SupabaseClient,
  sessao: SessaoDoSite,
  form: z.infer<typeof formularioSchema>,
): Promise<AberturaDaConversa> {
  const telefone = normalizePhoneBR(form.telefone);
  if (!telefone) return { ok: false, motivo: "telefone_invalido" };
  const email = form.email ? form.email.toLowerCase() : null;
  const org = sessao.organizationId;

  let contactId: string | null = null;
  let fichaExistente = false;
  const peloTelefone = await encontrarContatoPorTelefoneComBloqueio(admin, org, telefone);
  if (peloTelefone) {
    if (peloTelefone.is_blocked || peloTelefone.is_personal) return { ok: false, motivo: "contato_bloqueado" };
    contactId = peloTelefone.id;
    fichaExistente = true;
  }
  if (!contactId && email) {
    const peloEmail = await encontrarContatoPorEmail(admin, org, email);
    if (peloEmail) {
      // A mesma recusa do ramo por telefone: bloqueada ou pessoal não abre chat.
      const { data: marca, error: erroDaMarca } = await admin
        .from("contacts")
        .select("is_blocked, is_personal")
        .eq("organization_id", org)
        .eq("id", peloEmail.id)
        .maybeSingle();
      if (erroDaMarca || !marca) return { ok: false, motivo: "falha" };
      const m = marca as { is_blocked: boolean | null; is_personal: boolean | null };
      if (m.is_blocked || m.is_personal) return { ok: false, motivo: "contato_bloqueado" };
      contactId = peloEmail.id;
      fichaExistente = true;
    }
  }
  if (!contactId) {
    const { data, error } = await admin
      .from("contacts")
      .insert({ organization_id: org, name: form.nome, phone_number: telefone, ...(email ? { email } : {}), source: CANAL_DO_SITE })
      .select("id")
      .single();
    if (error?.code === "23505") {
      // Corrida com outra entrada (o mesmo telefone chegou agora pelo WhatsApp):
      // a ficha já existe, então é ela.
      const depois = await encontrarContatoPorTelefoneComBloqueio(admin, org, telefone);
      if (depois && (depois.is_blocked || depois.is_personal)) return { ok: false, motivo: "contato_bloqueado" };
      contactId = depois?.id ?? null;
      fichaExistente = contactId !== null;
    } else if (!error && data) {
      contactId = (data as { id: string }).id;
    }
  }
  if (!contactId) return { ok: false, motivo: "falha" };
  if (fichaExistente && (await chatDoSiteParado(admin, org, { channelSessionId: sessao.id, contactId }))) {
    return { ok: false, motivo: "contato_bloqueado" };
  }

  const { data: conversa, error: erroDaConversa } = await admin.rpc("fn_upsert_wa_conversation" as never, {
    p_org: org,
    p_contact: contactId,
    p_session: sessao.id,
  } as never);
  if (erroDaConversa || !conversa) return { ok: false, motivo: "falha" };
  const conversationId = String(conversa);
  // A função nasce a conversa como `whatsapp`; o canal certo é o do site.
  await admin
    .from("conversations")
    .update({ channel: CANAL_DO_SITE })
    .eq("organization_id", org)
    .eq("id", conversationId)
    .neq("channel", CANAL_DO_SITE);

  const segredo = randomBytes(32).toString("base64url");
  const { error: erroDoVisitante } = await admin.from("site_chat_visitors").insert({
    organization_id: org,
    channel_session_id: sessao.id,
    contact_id: contactId,
    conversation_id: conversationId,
    token_hash: hashDoSegredo(segredo),
    ficha_existente: fichaExistente,
  });
  if (erroDoVisitante) return { ok: false, motivo: "falha" };
  return { ok: true, segredo, conversationId };
}

export interface Visitante {
  id: string;
  organizationId: string;
  contactId: string;
  conversationId: string;
  channelSessionId: string;
  /**
   * Chegou a uma ficha que já existia, sem prova de posse. `null` quando a ficha
   * nasceu deste visitante; senão, o instante do segredo: o widget só mostra o
   * que foi criado dali em diante.
   */
  semProvaDesde: string | null;
}

/** O visitante pelo segredo do navegador, só dentro da sessão da chave. */
export async function visitantePeloSegredo(
  admin: SupabaseClient,
  sessao: SessaoDoSite,
  segredo: string | null,
): Promise<Visitante | null> {
  if (!segredo || segredo.length < 20 || segredo.length > 200) return null;
  const { data } = await admin
    .from("site_chat_visitors")
    .select("id, contact_id, conversation_id, created_at, ficha_existente")
    .eq("organization_id", sessao.organizationId)
    .eq("channel_session_id", sessao.id)
    .eq("token_hash", hashDoSegredo(segredo))
    .maybeSingle();
  const v = data as {
    id: string;
    contact_id: string;
    conversation_id: string;
    created_at: string;
    ficha_existente: boolean | null;
  } | null;
  if (!v) return null;
  return {
    id: v.id,
    organizationId: sessao.organizationId,
    contactId: v.contact_id,
    conversationId: v.conversation_id,
    channelSessionId: sessao.id,
    semProvaDesde: v.ficha_existente === false ? null : v.created_at,
  };
}

/**
 * A mensagem que o visitante escreveu: entra na Inbox como qualquer mensagem recebida.
 *
 * Com o chat do site parado, a mensagem fica gravada (a equipe vê) e nada nasce
 * dela. O pedido de parar do visitante sem prova para só o chat do site, no lugar
 * do opt-out da ficha inteira que `aplicarEfeitosPosEntrada` faria.
 */
export async function receberMensagemDoVisitante(
  admin: SupabaseClient,
  visitante: Visitante,
  texto: string,
): Promise<{ id: string; sent_at: string }> {
  const agora = new Date().toISOString();
  const { data, error } = await admin
    .from("messages")
    .insert({
      organization_id: visitante.organizationId,
      conversation_id: visitante.conversationId,
      contact_id: visitante.contactId,
      channel_session_id: visitante.channelSessionId,
      external_id: `site:${randomUUID()}`,
      direction: "inbound",
      sent_via: "external_device",
      status: "delivered",
      type: "text",
      body: texto,
      sent_at: agora,
    })
    .select("id, sent_at")
    .single();
  if (error || !data) throw new Error(`site_inbound_insert_failed: ${error?.message ?? "sem id"}`);
  const mensagem = data as { id: string; sent_at: string };

  await admin
    .from("site_chat_visitors")
    .update({ last_seen_at: agora })
    .eq("organization_id", visitante.organizationId)
    .eq("id", visitante.id);
  await marcarConversaComMensagem(admin, {
    organizationId: visitante.organizationId,
    conversationId: visitante.conversationId,
    direction: "inbound",
    preview: texto.slice(0, 140),
    at: mensagem.sent_at,
    canal: CANAL_DO_SITE,
  });
  if (await chatDoSiteParado(admin, visitante.organizationId, { conversationId: visitante.conversationId })) {
    return mensagem;
  }
  if (visitante.semProvaDesde !== null && ehPedidoDeOptOut(texto)) {
    await pararChatDoSite(admin, visitante.organizationId, visitante.conversationId);
    logger.info("[chat-do-site] pedido de parar do visitante sem prova: só o chat do site parou", {
      organization_id: visitante.organizationId,
      conversation_id: visitante.conversationId,
    });
    await audit({
      action: "site_chat.visitor_stopped",
      organizationId: visitante.organizationId,
      resourceType: "conversation",
      resourceId: visitante.conversationId,
      metadata: { reason: "stop_keyword", contact_id: visitante.contactId, escopo: "chat_do_site" },
    });
    return mensagem;
  }
  const { data: contato } = await admin
    .from("contacts")
    .select("name")
    .eq("organization_id", visitante.organizationId)
    .eq("id", visitante.contactId)
    .maybeSingle();
  await aplicarEfeitosPosEntrada(admin as Parameters<typeof aplicarEfeitosPosEntrada>[0], {
    organizationId: visitante.organizationId,
    contactId: visitante.contactId,
    conversationId: visitante.conversationId,
    messageId: mensagem.id,
    channelSessionId: visitante.channelSessionId,
    texto,
    nomeDoContato: (contato as { name: string | null } | null)?.name ?? null,
    origem: CANAL_DO_SITE,
    canal: CANAL_DO_SITE,
  });
  return mensagem;
}

export interface MensagemDoWidget {
  id: string;
  de: "visitante" | "empresa";
  texto: string;
  em: string;
}

/** As mensagens da conversa que o widget mostra, da mais antiga para a mais nova. */
export async function mensagensParaOWidget(
  admin: SupabaseClient,
  visitante: Visitante,
  depoisDe: string | null,
): Promise<MensagemDoWidget[]> {
  let q = admin
    .from("messages")
    .select("id, direction, type, body, sent_at, status")
    .eq("organization_id", visitante.organizationId)
    .eq("conversation_id", visitante.conversationId)
    .order("sent_at", { ascending: true })
    .limit(100);
  // Sem prova de posse: nada do que existia antes do segredo, de nenhum canal.
  if (visitante.semProvaDesde) q = q.gte("created_at", visitante.semProvaDesde);
  if (depoisDe && !Number.isNaN(Date.parse(depoisDe))) q = q.gt("sent_at", depoisDe);
  const { data } = await q;
  return ((data ?? []) as Array<{
    id: string;
    direction: string;
    type: string;
    body: string | null;
    sent_at: string;
    status: string | null;
  }>)
    // A resposta que não saiu (falhou ou ainda está na fila) não aparece para o visitante.
    .filter((m) => m.direction === "inbound" || ["sent", "delivered", "read"].includes(m.status ?? ""))
    .map((m) => ({
      id: m.id,
      de: m.direction === "inbound" ? ("visitante" as const) : ("empresa" as const),
      texto: m.body?.trim() ? m.body : m.type === "text" ? "" : "[arquivo]",
      em: m.sent_at,
    }))
    .filter((m) => m.texto !== "");
}
