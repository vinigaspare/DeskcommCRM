/**
 * NAUTILUS: A ENTRADA DO E-MAIL — da INBOX da caixa conectada para a Inbox do CRM.
 *
 * Chamada pela rodada `cron/email-inbound`. Lê só o que chegou DEPOIS da última
 * leitura (`metadata.email.ultimaUid`); na primeira vez, o ponteiro nasce no
 * `uidNext` da conexão, então a caixa antiga não é importada. Cada e-mail vira
 * mensagem recebida na conversa do contato (achado ou criado pelo e-mail) e
 * passa por `pos-entrada`, como qualquer canal. O `Message-ID` é o
 * `external_id`: ler duas vezes o mesmo e-mail não duplica nada.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { simpleParser, type ParsedMail } from "mailparser";

import { aplicarEfeitosPosEntrada } from "@/lib/channels/pos-entrada";
import { marcarConversaComMensagem } from "@/lib/channels/marcar-conversa";
import { encontrarContatoPorEmail } from "@/lib/contacts/conflito-unico";

import { clienteImap, mensagemDoErro, type CaixaConectada } from "./caixa";

export const CANAL_DO_EMAIL = "email";
/** E-mails por caixa por rodada: o resto fica para o minuto seguinte. */
const POR_RODADA = 20;
const TAMANHO_MAXIMO_DO_CORPO = 8000;

/**
 * O texto novo de uma resposta, sem o histórico citado. Corta na primeira linha
 * que abre a citação ("Em ... escreveu:", "On ... wrote:", "-----Original
 * Message-----", "De: ...") e tira as linhas começadas por ">".
 */
export function textoNovoDoEmail(texto: string): string {
  const linhas = texto.replace(/\r\n/g, "\n").split("\n");
  const saida: string[] = [];
  for (const linha of linhas) {
    const l = linha.trim();
    if (/^(em|on)\s.+(escreveu|wrote)\s*:\s*$/i.test(l)) break;
    if (/^-{2,}\s*(original message|mensagem original)\s*-{2,}$/i.test(l)) break;
    if (/^(de|from):\s.+@/i.test(l) && saida.length > 0) break;
    if (l.startsWith(">")) continue;
    saida.push(linha);
  }
  return saida.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, TAMANHO_MAXIMO_DO_CORPO);
}

/**
 * E-mail que nenhuma pessoa escreveu não é conversa: não abre negócio nem acorda
 * a IA. Pula três famílias:
 * - resposta automática ("estou de férias"): `Auto-Submitted`, `Precedence`, `X-Autoreply`;
 * - newsletter e lista: `List-Unsubscribe`, `List-Id`, `List-Post`;
 * - disparo por plataforma (alerta de sistema, aviso de cobrança, notificação):
 *   os cabeçalhos que SES/Resend, SendGrid, Mailgun e Mailchimp carimbam, e o
 *   remetente "não responda".
 * Gmail, Outlook e Workspace de gente não põem nenhum desses.
 */
const CABECALHOS_DE_LISTA = ["list-unsubscribe", "list-id", "list-post"];
const CABECALHOS_DE_DISPARO = ["feedback-id", "x-ses-outgoing", "x-sg-eid", "x-mailgun-sid", "x-mc-user", "x-campaign", "x-csa-complaints"];
const REMETENTE_AUTOMATICO =
  /^(no-?reply|do-?not-?reply|nao-?responda|mailer-daemon|postmaster|bounces?|notifica(coes|cao|tions?)|alertas?)([+._-]|$)/i;

export function ehEmailAutomatico(m: Pick<ParsedMail, "headers">, remetente?: string | null): boolean {
  const auto = String(m.headers.get("auto-submitted") ?? "").toLowerCase();
  if (auto && auto !== "no") return true;
  const precedencia = String(m.headers.get("precedence") ?? "").toLowerCase();
  if (["bulk", "junk", "list", "auto_reply"].includes(precedencia) || m.headers.has("x-autoreply")) return true;
  if ([...CABECALHOS_DE_LISTA, ...CABECALHOS_DE_DISPARO].some((c) => m.headers.has(c))) return true;
  return REMETENTE_AUTOMATICO.test((remetente ?? "").split("@")[0] ?? "");
}

export interface ResultadoDaLeitura {
  lidos: number;
  pulados: number;
  erro: string | null;
}

export async function lerCaixa(admin: SupabaseClient, caixa: CaixaConectada): Promise<ResultadoDaLeitura> {
  const r: ResultadoDaLeitura = { lidos: 0, pulados: 0, erro: null };
  const imap = clienteImap(caixa.config, caixa.senha);
  let ultima = caixa.config.ultimaUid;
  let validade = caixa.config.uidValidity;
  try {
    await imap.connect();
    const trava = await imap.getMailboxLock("INBOX", { readOnly: true });
    try {
      const mb = imap.mailbox;
      const uidNext = mb ? Number(mb.uidNext) : 0;
      const uidValidity = mb ? String(mb.uidValidity) : "";
      // Caixa recriada (UIDVALIDITY mudou) ou ponteiro ainda não gravado: começa
      // do que chegar a partir de agora, sem reimportar a caixa.
      if (ultima === undefined || validade !== uidValidity) {
        ultima = uidNext - 1;
        validade = uidValidity;
      } else if (uidNext - 1 > ultima) {
        const fim = Math.min(uidNext - 1, ultima + POR_RODADA);
        for await (const msg of imap.fetch(`${ultima + 1}:${fim}`, { uid: true, source: true }, { uid: true })) {
          if (!msg.source || msg.uid <= ultima) continue;
          const parsed = await simpleParser(msg.source);
          const entrou = await receberEmail(admin, caixa, parsed);
          if (entrou) r.lidos++;
          else r.pulados++;
          ultima = Math.max(ultima, msg.uid);
        }
        ultima = Math.max(ultima, fim);
      }
    } finally {
      trava.release();
    }
    await imap.logout();
  } catch (err) {
    imap.close();
    r.erro = mensagemDoErro(err);
  }
  await admin
    .from("channel_sessions")
    .update({
      metadata: {
        ...caixa.metadata,
        email: {
          ...caixa.config,
          ...(ultima !== undefined ? { ultimaUid: ultima } : {}),
          ...(validade ? { uidValidity: validade } : {}),
          ultimaLeitura: new Date().toISOString(),
          erro: r.erro,
        },
      },
      status: r.erro ? "FAILED" : "WORKING",
      status_reason: r.erro ? "email_leitura_falhou" : null,
    })
    .eq("organization_id", caixa.organizationId)
    .eq("id", caixa.id);
  return r;
}

/** Um e-mail para dentro do CRM. `false` = pulado (próprio, sem remetente, automático, de lista ou repetido). */
export async function receberEmail(
  admin: SupabaseClient,
  caixa: CaixaConectada,
  m: ParsedMail,
): Promise<boolean> {
  const remetente = m.from?.value?.[0];
  const email = remetente?.address?.trim().toLowerCase();
  if (!email || email === caixa.endereco.toLowerCase()) return false;
  if (ehEmailAutomatico(m, email)) return false;
  const org = caixa.organizationId;
  const messageId = (m.messageId ?? "").trim();
  const assunto = (m.subject ?? "").trim().slice(0, 300);
  const corpo = textoNovoDoEmail(m.text ?? "") || assunto;
  if (!corpo) return false;

  let contactId = (await encontrarContatoPorEmail(admin, org, email))?.id ?? null;
  if (!contactId) {
    const { data, error } = await admin
      .from("contacts")
      .insert({ organization_id: org, email, name: remetente?.name?.trim() || null, source: CANAL_DO_EMAIL })
      .select("id")
      .single();
    if (error?.code === "23505") contactId = (await encontrarContatoPorEmail(admin, org, email))?.id ?? null;
    else if (!error && data) contactId = (data as { id: string }).id;
  }
  if (!contactId) return false;

  const { data: conversa, error: erroDaConversa } = await admin.rpc("fn_upsert_wa_conversation" as never, {
    p_org: org,
    p_contact: contactId,
    p_session: caixa.id,
  } as never);
  if (erroDaConversa || !conversa) return false;
  const conversationId = String(conversa);
  // A função nasce a conversa como `whatsapp`; aqui ela vira `email`, e o
  // endereço do cliente fica como o fio da conversa (é para onde a resposta vai).
  await admin
    .from("conversations")
    .update({ channel: CANAL_DO_EMAIL, provider_conversation_id: email })
    .eq("organization_id", org)
    .eq("id", conversationId);

  const enviadoEm = (m.date ?? new Date()).toISOString();
  const { data: msg, error } = await admin
    .from("messages")
    .insert({
      organization_id: org,
      conversation_id: conversationId,
      contact_id: contactId,
      channel_session_id: caixa.id,
      external_id: `email:${messageId || `${email}:${enviadoEm}`}`,
      direction: "inbound",
      sent_via: "external_device",
      status: "delivered",
      type: "text",
      body: corpo,
      sent_at: enviadoEm,
      metadata: {
        email: {
          assunto,
          message_id: messageId || null,
          references: Array.isArray(m.references) ? m.references : m.references ? [m.references] : [],
        },
      },
    })
    .select("id")
    .single();
  if (error?.code === "23505") return false;
  if (error || !msg) throw new Error(`email_inbound_insert_failed: ${error?.message ?? "sem id"}`);
  const messageRowId = (msg as { id: string }).id;

  await marcarConversaComMensagem(admin, {
    organizationId: org,
    conversationId,
    direction: "inbound",
    preview: (assunto ? `${assunto}: ${corpo}` : corpo).slice(0, 140),
    at: enviadoEm,
    canal: CANAL_DO_EMAIL,
  });
  await aplicarEfeitosPosEntrada(admin as Parameters<typeof aplicarEfeitosPosEntrada>[0], {
    organizationId: org,
    contactId,
    conversationId,
    messageId: messageRowId,
    channelSessionId: caixa.id,
    texto: corpo,
    nomeDoContato: remetente?.name?.trim() || null,
    origem: CANAL_DO_EMAIL,
    canal: CANAL_DO_EMAIL,
  });
  return true;
}
