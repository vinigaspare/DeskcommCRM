/**
 * NAUTILUS: AS AÇÕES DO INSTAGRAM NAS AUTOMAÇÕES (Fase 3 do plano).
 *
 * - `instagram_reply_comment`: responde o comentário em PÚBLICO, sorteando uma
 *   das respostas cadastradas (a conta não repete a mesma frase a cada post).
 * - `instagram_send_dm`: manda DM. Se a regra veio de comentário, sai como
 *   RESPOSTA PRIVADA ao comentário (a Meta aceita uma por comentário, até 7
 *   dias); se veio do Direct, sai como DM comum, dentro da janela de 24 h.
 *
 * Travas herdadas do Motor de DM: cada comentário recebe no máximo uma
 * resposta pública e uma privada, reservadas em `instagram_comentarios` ANTES
 * de chamar a Meta (duas regras no mesmo comentário não respondem duas vezes);
 * comentário com mais de 7 dias não recebe resposta privada.
 *
 * Fase 4 (9916): a DM leva até 3 botões. "Abrir link" passa pelo link
 * rastreado (`/api/v1/ir/...`, alimenta `fluxo.clicou_no_link`); "continuar
 * fluxo" é um postback `nautilus:b:<regra>:<botão>`, que volta pelo webhook
 * como o gatilho `instagram.button_clicked`. A imagem opcional sai antes do
 * texto, só na DM do Direct: a resposta privada é uma mensagem só.
 */
import { randomInt } from "node:crypto";

import {
  ErroDoInstagram,
  enviarComBotoes,
  enviarMensagem,
  respostaPrivada,
  responderComentario,
  type BotaoDeSaida,
} from "@/lib/channels/instagram/api";
import { contaPelaSessao } from "@/lib/channels/instagram/conta";
import { idExternoDoInstagram } from "@/lib/channels/instagram/ids";
import { configDaDmDoInstagramSchema, payloadDoBotao } from "@/lib/automation/gatilhos-do-instagram";
import { urlDoLinkRastreado } from "@/lib/automation/link-rastreado";
import { renderTemplate } from "@/lib/automation/template";
import type { ActionCtx, ActionExecutor, ActionResultDetail } from "@/lib/automation/types";

import { registerAction } from "./index";

const PRAZO_DA_RESPOSTA_PRIVADA_MS = 7 * 86_400_000;

interface ContatoDoContexto {
  id: string;
  is_blocked?: boolean;
  consent?: { marketing?: { declined_at?: string | null } | null } | null;
  source_metadata?: { instagram?: { igsid?: string | null } | null } | null;
}

/** As mesmas guardas do envio por WhatsApp, menos o telefone (o contato do Instagram não tem). */
function guardaDoContato(ctx: ActionCtx): { ok: true; contato: ContatoDoContexto } | { ok: false; motivo: string } {
  const contato = ctx.context.contact as ContatoDoContexto | undefined;
  if (!contato) return { ok: false, motivo: "no_contact" };
  if (contato.is_blocked) return { ok: false, motivo: "contact_blocked" };
  if (contato.consent?.marketing?.declined_at) return { ok: false, motivo: "consent_declined" };
  return { ok: true, contato };
}

function codigoDoErro(err: unknown): string {
  if (err instanceof ErroDoInstagram) {
    if (err.tokenMorto) return "instagram_token_invalido";
    if (err.foraDaJanela) return "instagram_fora_da_janela";
    return "instagram_erro_da_meta";
  }
  return "instagram_erro_da_meta";
}

function payloadDo(ctx: ActionCtx): Record<string, unknown> {
  return (ctx.event.payload ?? {}) as Record<string, unknown>;
}

/** Reserva a resposta do comentário (pública ou privada). `false` = já respondido, antigo ou desconhecido. */
async function reservarResposta(
  ctx: ActionCtx,
  commentId: string,
  coluna: "resposta_publica_em" | "resposta_privada_em",
): Promise<"ok" | "ja_respondido" | "antigo"> {
  let q = ctx.admin
    .from("instagram_comentarios")
    .update({ [coluna]: new Date().toISOString() })
    .eq("organization_id", ctx.organizationId)
    .eq("comment_id", commentId)
    .is(coluna, null);
  if (coluna === "resposta_privada_em") {
    q = q.gte("comentado_em", new Date(Date.now() - PRAZO_DA_RESPOSTA_PRIVADA_MS).toISOString());
  }
  const { data } = await q.select("id");
  if ((data ?? []).length > 0) return "ok";
  if (coluna === "resposta_publica_em") return "ja_respondido";
  const { data: linha } = await ctx.admin
    .from("instagram_comentarios")
    .select("resposta_privada_em")
    .eq("organization_id", ctx.organizationId)
    .eq("comment_id", commentId)
    .maybeSingle();
  return (linha as { resposta_privada_em: string | null } | null)?.resposta_privada_em ? "ja_respondido" : "antigo";
}

/** Devolve a reserva quando a Meta recusou: a próxima regra (ou nova tentativa) pode responder. */
async function devolverReserva(ctx: ActionCtx, commentId: string, coluna: "resposta_publica_em" | "resposta_privada_em") {
  await ctx.admin
    .from("instagram_comentarios")
    .update({ [coluna]: null })
    .eq("organization_id", ctx.organizationId)
    .eq("comment_id", commentId);
}

async function responderEmPublico(ctx: ActionCtx, config: Record<string, unknown>): Promise<ActionResultDetail> {
  const tipo = "instagram_reply_comment";
  const respostas = (Array.isArray(config.respostas) ? config.respostas : []).filter(
    (r): r is string => typeof r === "string" && r.trim().length > 0,
  );
  if (respostas.length === 0) return { type: tipo, status: "failed", error: "missing_config" };
  const p = payloadDo(ctx);
  const commentId = typeof p.comment_id === "string" ? p.comment_id : "";
  const sessao = typeof p.channel_session_id === "string" ? p.channel_session_id : "";
  if (!commentId || !sessao) return { type: tipo, status: "skipped", detail: { reason: "instagram_sem_comentario" } };
  const conta = await contaPelaSessao(ctx.admin, ctx.organizationId, sessao);
  if (!conta) return { type: tipo, status: "failed", error: "instagram_conta_indisponivel" };
  if ((await reservarResposta(ctx, commentId, "resposta_publica_em")) !== "ok") {
    return { type: tipo, status: "skipped", detail: { reason: "instagram_ja_respondido" } };
  }
  const texto = renderTemplate(respostas[randomInt(respostas.length)]!, ctx.context).trim();
  try {
    const id = await responderComentario(conta.token, commentId, texto);
    return { type: tipo, status: "success", detail: { comment_id: commentId, resposta_id: id } };
  } catch (err) {
    await devolverReserva(ctx, commentId, "resposta_publica_em");
    return { type: tipo, status: "failed", error: codigoDoErro(err) };
  }
}

/** Os botões prontos para a Meta: link rastreado ou postback desta regra. */
function botoesDeSaida(ctx: ActionCtx, config: Record<string, unknown>, contatoId: string): BotaoDeSaida[] {
  const lido = configDaDmDoInstagramSchema.safeParse(config);
  if (!lido.success) return [];
  return (lido.data.botoes ?? []).map((b): BotaoDeSaida =>
    b.tipo === "link"
      ? {
          tipo: "link",
          titulo: b.titulo,
          url: urlDoLinkRastreado({ o: ctx.organizationId, r: ctx.ruleId, b: b.id, c: contatoId, u: b.url! }),
        }
      : { tipo: "fluxo", titulo: b.titulo, payload: payloadDoBotao(ctx.ruleId, b.id) },
  );
}

async function mandarDm(ctx: ActionCtx, config: Record<string, unknown>): Promise<ActionResultDetail> {
  const tipo = "instagram_send_dm";
  const modelo = typeof config.mensagem === "string" ? config.mensagem : "";
  if (!modelo.trim()) return { type: tipo, status: "failed", error: "missing_config" };
  const imagem = typeof config.imagem_url === "string" && /^https:\/\//.test(config.imagem_url) ? config.imagem_url : null;
  const guarda = guardaDoContato(ctx);
  if (!guarda.ok) return { type: tipo, status: "skipped", detail: { reason: guarda.motivo } };
  const p = payloadDo(ctx);
  const sessao = typeof p.channel_session_id === "string" ? p.channel_session_id : "";
  if (!sessao) return { type: tipo, status: "skipped", detail: { reason: "instagram_sem_destinatario" } };
  const conta = await contaPelaSessao(ctx.admin, ctx.organizationId, sessao);
  if (!conta) return { type: tipo, status: "failed", error: "instagram_conta_indisponivel" };
  const texto = renderTemplate(modelo, ctx.context).trim();
  const botoes = botoesDeSaida(ctx, config, guarda.contato.id);

  // Veio de comentário: resposta privada, uma por comentário, até 7 dias.
  const commentId = typeof p.comment_id === "string" ? p.comment_id : "";
  if (commentId) {
    const reserva = await reservarResposta(ctx, commentId, "resposta_privada_em");
    if (reserva !== "ok") {
      return { type: tipo, status: "skipped", detail: { reason: reserva === "antigo" ? "instagram_comentario_antigo" : "instagram_ja_respondido" } };
    }
    try {
      const mid = botoes.length
        ? await enviarComBotoes(conta.token, { comment_id: commentId }, texto, botoes)
        : await respostaPrivada(conta.token, commentId, texto);
      return { type: tipo, status: "success", detail: { comment_id: commentId, external_id: idExternoDoInstagram(mid) } };
    } catch (err) {
      await devolverReserva(ctx, commentId, "resposta_privada_em");
      return { type: tipo, status: "failed", error: codigoDoErro(err) };
    }
  }

  // Veio do Direct: DM comum para quem escreveu.
  const igsid =
    (typeof p.igsid === "string" && p.igsid) || guarda.contato.source_metadata?.instagram?.igsid || "";
  if (!igsid) return { type: tipo, status: "skipped", detail: { reason: "instagram_sem_destinatario" } };
  try {
    if (imagem) await enviarMensagem(conta.token, igsid, { anexo: { tipo: "image", url: imagem } });
    const mid = botoes.length
      ? await enviarComBotoes(conta.token, { id: igsid }, texto, botoes)
      : await enviarMensagem(conta.token, igsid, { texto });
    const conversationId = typeof p.conversation_id === "string" ? p.conversation_id : null;
    if (conversationId) {
      // A linha nasce aqui, marcada como da automação; o eco da Meta, com o mesmo
      // `mid`, é pulado pelo índice único.
      await ctx.admin.from("messages").insert({
        organization_id: ctx.organizationId,
        conversation_id: conversationId,
        contact_id: guarda.contato.id,
        channel_session_id: conta.id,
        external_id: idExternoDoInstagram(mid),
        direction: "outbound",
        sent_via: "automation",
        status: "sent",
        type: "text",
        body: texto,
        sent_at: new Date().toISOString(),
        metadata: { automacao: { regra_id: ctx.ruleId } },
      });
    }
    return { type: tipo, status: "success", detail: { external_id: idExternoDoInstagram(mid) } };
  } catch (err) {
    return { type: tipo, status: "failed", error: codigoDoErro(err) };
  }
}

export const acaoDeResponderComentario: ActionExecutor = { type: "instagram_reply_comment", execute: responderEmPublico };
export const acaoDeMandarDm: ActionExecutor = { type: "instagram_send_dm", execute: mandarDm };

registerAction(acaoDeResponderComentario);
registerAction(acaoDeMandarDm);
