/**
 * NAUTILUS: A ENTRADA DO INSTAGRAM — do Direct da conta para a Inbox do CRM.
 *
 * Chamada pelo webhook `/api/v1/webhooks/instagram` com o corpo já conferido.
 * Cada mensagem recebida vira mensagem na conversa do contato (achado ou criado
 * pelo id que o Instagram dá a quem escreveu) e passa por `pos-entrada`, como
 * qualquer canal. O `mid` é o `external_id`: o reenvio da Meta não duplica.
 *
 * O ECO (mensagem que a própria conta mandou) entra como histórico e nunca
 * dispara nada. Quando a resposta saiu pelo CRM, o eco tem o mesmo `mid` que o
 * envio gravou e é pulado pelo índice único.
 *
 * Fase 3 (9915): cada DM recebida também emite `instagram.dm_received`, e cada
 * comentário de outra pessoa num post da conta é gravado em
 * `instagram_comentarios` (um por `comment_id`: o reenvio da Meta não dispara
 * de novo) e emite `instagram.comment_received`. Os dois são gatilhos das
 * automações (`lib/automation/gatilhos-do-instagram.ts`).
 *
 * Fase 4 (9916): o toque num botão "continuar fluxo" (postback com payload
 * `nautilus:b:...`) entra na conversa como mensagem recebida (abre a janela de
 * 24 h, como a Meta faz) e emite `instagram.button_clicked`. Postback de outro
 * sistema (os botões do Motor de DM, por exemplo) é ignorado.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { aplicarEfeitosPosEntrada } from "@/lib/channels/pos-entrada";
import { marcarConversaComMensagem } from "@/lib/channels/marcar-conversa";
import { logger } from "@/lib/logger";

import { lerPerfilDoContato } from "./api";
import { contaPeloIdDoInstagram, type ContaConectada } from "./conta";
import { identidadeDoContato, idExternoDoInstagram } from "./ids";
import { lerPayloadDoBotao } from "@/lib/automation/gatilhos-do-instagram";

export { identidadeDoContato, idExternoDoInstagram };

export const CANAL_DO_INSTAGRAM = "instagram";
const TAMANHO_MAXIMO_DO_TEXTO = 8000;


interface AnexoRecebido {
  type?: string;
  payload?: { url?: string; title?: string } | null;
}

export interface MensagemDoWebhook {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    is_unsupported?: boolean;
    attachments?: AnexoRecebido[];
    reply_to?: { mid?: string; story?: { id?: string; url?: string } };
    quick_reply?: { payload?: string };
  };
  postback?: { mid?: string; title?: string; payload?: string };
  read?: { mid?: string };
  reaction?: unknown;
}

export interface CorpoDoWebhook {
  object?: string;
  entry?: { id?: string; time?: number; messaging?: MensagemDoWebhook[]; changes?: unknown[] }[];
}

export interface ResultadoDaEntrada {
  recebidas: number;
  comentarios: number;
  cliques: number;
  ecos: number;
  lidas: number;
  ignorados: number;
  contaDesconhecida: number;
}

type TipoDaMensagem = "text" | "image" | "video" | "audio" | "document";

/** O primeiro anexo decide o tipo; story compartilhado e reel viram link no texto. */
export function lerConteudo(m: NonNullable<MensagemDoWebhook["message"]>): {
  tipo: TipoDaMensagem;
  texto: string;
  midia: string | null;
} {
  const texto = (m.text ?? m.quick_reply?.payload ?? "").trim().slice(0, TAMANHO_MAXIMO_DO_TEXTO);
  const anexo = m.attachments?.[0];
  const url = anexo?.payload?.url ?? null;
  const porTipo: Record<string, TipoDaMensagem> = { image: "image", video: "video", audio: "audio", file: "document" };
  const tipo = anexo?.type ? porTipo[anexo.type] : undefined;
  if (tipo && url) return { tipo, texto, midia: url };
  if (anexo) {
    const rotulo =
      anexo.type === "story_mention"
        ? "[Mencionou você no story]"
        : anexo.type === "share" || anexo.type === "ig_reel" || anexo.type === "reel"
          ? "[Compartilhou um post]"
          : "[Anexo]";
    return { tipo: "text", texto: [texto, rotulo, url].filter(Boolean).join("\n"), midia: null };
  }
  if (m.reply_to?.story) {
    return { tipo: "text", texto: texto ? `[Respondeu ao story] ${texto}` : "[Respondeu ao story]", midia: null };
  }
  return { tipo: "text", texto, midia: null };
}

async function contatoDoInstagram(
  admin: SupabaseClient,
  conta: ContaConectada,
  igsid: string,
  /** O @ que o evento já trouxe (o comentário traz), para quando o perfil não responde. */
  usuarioConhecido?: string | null,
): Promise<{ id: string; nome: string | null }> {
  const org = conta.organizationId;
  const identidade = identidadeDoContato(conta.contaId, igsid);
  const buscar = async () => {
    const { data, error } = await admin
      .from("contacts")
      .select("id, name")
      .eq("organization_id", org)
      .eq("social_identity", identidade)
      .is("is_merged_into", null)
      .maybeSingle();
    if (error) throw new Error("instagram_contact_lookup_failed");
    return data as { id: string; name: string | null } | null;
  };
  const existente = await buscar();
  if (existente) return { id: existente.id, nome: existente.name };

  // O perfil só responde para quem já escreveu, que é justamente quem chega aqui.
  // Se a Meta falhar, o contato nasce sem nome e o próximo evento tenta de novo.
  const perfil = await lerPerfilDoContato(conta.token, igsid).catch(() => null);
  const usuario = perfil?.usuario ?? usuarioConhecido ?? null;
  const nome = perfil?.nome?.trim() || (usuario ? `@${usuario}` : null);
  const { data, error } = await admin
    .from("contacts")
    .insert({
      organization_id: org,
      social_identity: identidade,
      name: nome,
      display_name: nome,
      source: CANAL_DO_INSTAGRAM,
      source_metadata: { instagram: { igsid, usuario, foto: perfil?.foto ?? null } },
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const vencedor = await buscar();
    if (vencedor) return { id: vencedor.id, nome: vencedor.name };
  }
  if (error || !data) throw new Error(`instagram_contact_create_failed: ${error?.message ?? "sem id"}`);
  return { id: (data as { id: string }).id, nome };
}

async function conversaDoContato(
  admin: SupabaseClient,
  conta: ContaConectada,
  contactId: string,
  igsid: string,
): Promise<string> {
  const { data, error } = await admin.rpc("fn_upsert_wa_conversation" as never, {
    p_org: conta.organizationId,
    p_contact: contactId,
    p_session: conta.id,
  } as never);
  if (error || !data) throw new Error(`instagram_conversation_failed: ${error?.message ?? "sem id"}`);
  const conversationId = String(data);
  // A função nasce a conversa como `whatsapp`; aqui ela vira `instagram`, e o id
  // de quem escreveu fica como o fio da conversa (é para ele que a resposta vai).
  await admin
    .from("conversations")
    .update({ channel: CANAL_DO_INSTAGRAM, provider_conversation_id: igsid })
    .eq("organization_id", conta.organizationId)
    .eq("id", conversationId);
  return conversationId;
}

/** Uma mensagem do Direct. `false` = pulada (repetida, apagada, sem conteúdo). */
async function receberMensagem(admin: SupabaseClient, conta: ContaConectada, ev: MensagemDoWebhook): Promise<"recebida" | "eco" | "pulada"> {
  const m = ev.message;
  if (!m?.mid || m.is_deleted) return "pulada";
  const eco = Boolean(m.is_echo);
  const igsid = String((eco ? ev.recipient?.id : ev.sender?.id) ?? "");
  if (!igsid || igsid === conta.contaId) return "pulada";
  const { tipo, texto, midia } = lerConteudo(m);
  if (!texto && !midia) return "pulada";

  const externalId = idExternoDoInstagram(m.mid);
  // Eco do que o CRM mandou: o envio já gravou a linha com este `mid`.
  if (eco) {
    const { data: ja } = await admin
      .from("messages")
      .select("id")
      .eq("organization_id", conta.organizationId)
      .eq("external_id", externalId)
      .maybeSingle();
    if (ja) return "pulada";
  }

  const contato = await contatoDoInstagram(admin, conta, igsid);
  const conversationId = await conversaDoContato(admin, conta, contato.id, igsid);
  const enviadoEm = new Date(ev.timestamp ?? Date.now()).toISOString();
  const { data: msg, error } = await admin
    .from("messages")
    .insert({
      organization_id: conta.organizationId,
      conversation_id: conversationId,
      contact_id: contato.id,
      channel_session_id: conta.id,
      external_id: externalId,
      direction: eco ? "outbound" : "inbound",
      sent_via: "external_device",
      status: eco ? "sent" : "delivered",
      type: tipo,
      body: texto || null,
      media_url: midia,
      sent_at: enviadoEm,
      metadata: {
        instagram: {
          ...(m.reply_to?.story ? { story: m.reply_to.story } : {}),
          ...(m.reply_to?.mid ? { resposta_a: idExternoDoInstagram(m.reply_to.mid) } : {}),
        },
      },
    })
    .select("id")
    .single();
  if (error?.code === "23505") return "pulada";
  if (error || !msg) throw new Error(`instagram_inbound_insert_failed: ${error?.message ?? "sem id"}`);

  const previa = (texto || (tipo === "image" ? "[Imagem]" : tipo === "video" ? "[Vídeo]" : tipo === "audio" ? "[Áudio]" : "[Arquivo]")).slice(0, 140);
  await marcarConversaComMensagem(admin, {
    organizationId: conta.organizationId,
    conversationId,
    direction: eco ? "outbound" : "inbound",
    preview: previa,
    at: enviadoEm,
    canal: CANAL_DO_INSTAGRAM,
  });
  if (eco) return "eco";

  await emitirEvento(admin, conta, "instagram.dm_received", contato.id, {
    contact_id: contato.id,
    conversation_id: conversationId,
    channel_session_id: conta.id,
    message_id: (msg as { id: string }).id,
    igsid,
    text: texto,
    origem: m.reply_to?.story ? "resposta_story" : m.attachments?.[0]?.type === "story_mention" ? "mencao_story" : "dm",
  });
  await aplicarEfeitosPosEntrada(admin as Parameters<typeof aplicarEfeitosPosEntrada>[0], {
    organizationId: conta.organizationId,
    contactId: contato.id,
    conversationId,
    messageId: (msg as { id: string }).id,
    channelSessionId: conta.id,
    texto: texto || previa,
    nomeDoContato: contato.nome,
    origem: CANAL_DO_INSTAGRAM,
    canal: CANAL_DO_INSTAGRAM,
  });
  return "recebida";
}

/**
 * O evento de gatilho das automações. Falhar em emitir não derruba a entrada:
 * a mensagem já está na Inbox, e a automação perdida vira log.
 */
async function emitirEvento(
  admin: SupabaseClient,
  conta: ContaConectada,
  tipo: "instagram.comment_received" | "instagram.dm_received" | "instagram.button_clicked",
  contactId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin.rpc("emit_event" as never, {
    p_event_type: tipo,
    p_entity_kind: "contact",
    p_entity_id: contactId,
    p_payload: { organization_id: conta.organizationId, ...payload },
    p_metadata: { source: CANAL_DO_INSTAGRAM },
    p_organization_id: conta.organizationId,
  } as never);
  if (error) logger.warn("instagram: evento de automação não saiu", { tipo, sessao: conta.id, erro: error.message });
}

export interface ComentarioDoWebhook {
  field?: string;
  value?: {
    id?: string;
    text?: string;
    parent_id?: string;
    from?: { id?: string; username?: string };
    media?: { id?: string; media_product_type?: string };
  };
}

/** Um comentário num post da conta. `false` = pulado (da própria conta, repetido ou sem autor). */
async function receberComentario(admin: SupabaseClient, conta: ContaConectada, mudanca: ComentarioDoWebhook): Promise<boolean> {
  if (mudanca.field !== "comments") return false;
  const v = mudanca.value ?? {};
  const commentId = String(v.id ?? "");
  const autor = String(v.from?.id ?? "");
  // Comentário da própria conta (inclusive a resposta pública que a automação
  // deu) nunca dispara nada: seria a conta conversando com ela mesma.
  if (!commentId || !autor || autor === conta.contaId) return false;
  const texto = String(v.text ?? "").slice(0, 2200);
  const contato = await contatoDoInstagram(admin, conta, autor, v.from?.username ?? null);
  const { error } = await admin.from("instagram_comentarios").insert({
    organization_id: conta.organizationId,
    channel_session_id: conta.id,
    comment_id: commentId,
    media_id: v.media?.id ? String(v.media.id) : null,
    parent_id: v.parent_id ? String(v.parent_id) : null,
    contact_id: contato.id,
    autor_id: autor,
    autor_usuario: v.from?.username ?? null,
    texto,
  });
  if (error?.code === "23505") return false;
  if (error) throw new Error(`instagram_comment_insert_failed: ${error.message}`);
  await emitirEvento(admin, conta, "instagram.comment_received", contato.id, {
    contact_id: contato.id,
    channel_session_id: conta.id,
    comment_id: commentId,
    media_id: v.media?.id ? String(v.media.id) : null,
    media_tipo: v.media?.media_product_type ?? null,
    igsid: autor,
    usuario: v.from?.username ?? null,
    text: texto,
  });
  return true;
}

/** Toque num botão "continuar fluxo" de uma automação. `false` = de outro sistema, repetido ou sem autor. */
async function receberClique(admin: SupabaseClient, conta: ContaConectada, ev: MensagemDoWebhook): Promise<boolean> {
  const botao = lerPayloadDoBotao(String(ev.postback?.payload ?? ""));
  const igsid = String(ev.sender?.id ?? "");
  if (!botao || !igsid || igsid === conta.contaId) return false;
  const titulo = String(ev.postback?.title ?? "").slice(0, 60);
  const contato = await contatoDoInstagram(admin, conta, igsid);
  const conversationId = await conversaDoContato(admin, conta, contato.id, igsid);
  const enviadoEm = new Date(ev.timestamp ?? Date.now()).toISOString();
  const mid = ev.postback?.mid ? String(ev.postback.mid) : `${igsid}:${botao.regraId}:${botao.botaoId}:${enviadoEm}`;
  const { error } = await admin.from("messages").insert({
    organization_id: conta.organizationId,
    conversation_id: conversationId,
    contact_id: contato.id,
    channel_session_id: conta.id,
    external_id: idExternoDoInstagram(`clique:${mid}`),
    direction: "inbound",
    sent_via: "external_device",
    status: "delivered",
    type: "text",
    body: `[Tocou no botão] ${titulo}`,
    sent_at: enviadoEm,
    metadata: { instagram: { botao: { regra_id: botao.regraId, botao_id: botao.botaoId, titulo } } },
  });
  if (error?.code === "23505") return false;
  if (error) throw new Error(`instagram_click_insert_failed: ${error.message}`);
  await marcarConversaComMensagem(admin, {
    organizationId: conta.organizationId,
    conversationId,
    direction: "inbound",
    preview: `[Tocou no botão] ${titulo}`,
    at: enviadoEm,
    canal: CANAL_DO_INSTAGRAM,
  });
  await emitirEvento(admin, conta, "instagram.button_clicked", contato.id, {
    contact_id: contato.id,
    conversation_id: conversationId,
    channel_session_id: conta.id,
    igsid,
    regra_id: botao.regraId,
    botao_id: botao.botaoId,
    titulo,
    text: titulo,
  });
  return true;
}

/** "Visto": a mensagem que o CRM mandou foi lida. Só avança o status. */
async function marcarLida(admin: SupabaseClient, conta: ContaConectada, mid: string): Promise<boolean> {
  const { data } = await admin
    .from("messages")
    .update({ status: "read", read_at: new Date().toISOString() })
    .eq("organization_id", conta.organizationId)
    .eq("external_id", idExternoDoInstagram(mid))
    .eq("direction", "outbound")
    .neq("status", "read")
    .select("id");
  return (data ?? []).length > 0;
}

export async function receberEventoDoInstagram(admin: SupabaseClient, corpo: CorpoDoWebhook): Promise<ResultadoDaEntrada> {
  const r: ResultadoDaEntrada = { recebidas: 0, comentarios: 0, cliques: 0, ecos: 0, lidas: 0, ignorados: 0, contaDesconhecida: 0 };
  if (corpo.object !== "instagram") return r;
  const contas = new Map<string, ContaConectada | null>();
  for (const entrada of corpo.entry ?? []) {
    const contaId = String(entrada.id ?? "");
    if (!contas.has(contaId)) contas.set(contaId, contaId ? await contaPeloIdDoInstagram(admin, contaId) : null);
    const conta = contas.get(contaId) ?? null;
    if (!conta) {
      r.contaDesconhecida += (entrada.messaging?.length ?? 0) + (entrada.changes?.length ?? 0);
      continue;
    }
    for (const mudanca of (entrada.changes ?? []) as ComentarioDoWebhook[]) {
      try {
        if (await receberComentario(admin, conta, mudanca)) r.comentarios++;
        else r.ignorados++;
      } catch (err) {
        logger.error("instagram: comentário não entrou", {
          sessao: conta.id,
          erro: err instanceof Error ? err.message : String(err),
        });
        r.ignorados++;
      }
    }
    for (const ev of entrada.messaging ?? []) {
      try {
        if (ev.message) {
          const res = await receberMensagem(admin, conta, ev);
          if (res === "recebida") r.recebidas++;
          else if (res === "eco") r.ecos++;
          else r.ignorados++;
        } else if (ev.postback) {
          if (await receberClique(admin, conta, ev)) r.cliques++;
          else r.ignorados++;
        } else if (ev.read?.mid) {
          if (await marcarLida(admin, conta, ev.read.mid)) r.lidas++;
        } else {
          r.ignorados++;
        }
      } catch (err) {
        // Um evento ruim não derruba os outros do mesmo lote.
        logger.error("instagram: evento não entrou", {
          sessao: conta.id,
          erro: err instanceof Error ? err.message : String(err),
        });
        r.ignorados++;
      }
    }
  }
  return r;
}
