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
 * Comentário, clique em botão e menção em story ficam para as Fases 3 e 4 do
 * plano: aqui são contados e ignorados.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { aplicarEfeitosPosEntrada } from "@/lib/channels/pos-entrada";
import { marcarConversaComMensagem } from "@/lib/channels/marcar-conversa";
import { logger } from "@/lib/logger";

import { lerPerfilDoContato } from "./api";
import { contaPeloIdDoInstagram, type ContaConectada } from "./conta";
import { identidadeDoContato, idExternoDoInstagram } from "./ids";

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
  postback?: unknown;
  read?: { mid?: string };
  reaction?: unknown;
}

export interface CorpoDoWebhook {
  object?: string;
  entry?: { id?: string; time?: number; messaging?: MensagemDoWebhook[]; changes?: unknown[] }[];
}

export interface ResultadoDaEntrada {
  recebidas: number;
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
  const nome = perfil?.nome?.trim() || (perfil?.usuario ? `@${perfil.usuario}` : null);
  const { data, error } = await admin
    .from("contacts")
    .insert({
      organization_id: org,
      social_identity: identidade,
      name: nome,
      display_name: nome,
      source: CANAL_DO_INSTAGRAM,
      source_metadata: { instagram: { igsid, usuario: perfil?.usuario ?? null, foto: perfil?.foto ?? null } },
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
  const r: ResultadoDaEntrada = { recebidas: 0, ecos: 0, lidas: 0, ignorados: 0, contaDesconhecida: 0 };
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
    r.ignorados += entrada.changes?.length ?? 0;
    for (const ev of entrada.messaging ?? []) {
      try {
        if (ev.message) {
          const res = await receberMensagem(admin, conta, ev);
          if (res === "recebida") r.recebidas++;
          else if (res === "eco") r.ecos++;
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
