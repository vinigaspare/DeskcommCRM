/**
 * NAUTILUS: O ADAPTADOR DO E-MAIL — a resposta sai pela caixa da empresa.
 *
 * O destinatário é o endereço do cliente, guardado como fio da conversa
 * (`provider_conversation_id`, gravado pela entrada). A resposta vai com
 * "Re: <assunto>" e os cabeçalhos `In-Reply-To`/`References` do último e-mail
 * dele, para cair no mesmo fio no programa de e-mail do cliente. O remetente é
 * o endereço da caixa, com o nome que a empresa escolheu.
 */
import { buscarMidiaExterna } from "@/lib/messaging/media/url-de-midia-externa";
import { createAdminClient } from "@/lib/supabase/admin";

import { CHANNEL_PROVIDER_EMAIL } from "../capabilities";
import type { ChannelAdapter } from "../types";
import { caixaPeloEndereco, motivoDaRecusaDosServidores, transporteSmtp } from "./caixa";

interface EmailDoCliente {
  assunto: string | null;
  messageId: string | null;
  references: string[];
}

/** O último e-mail que o cliente mandou nesta conversa: dele saem assunto e fio. */
async function ultimoEmailDoCliente(
  organizationId: string,
  caixaId: string,
  enderecoDoCliente: string,
): Promise<EmailDoCliente | null> {
  const admin = createAdminClient();
  const { data: conversa } = await admin
    .from("conversations")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("channel_session_id", caixaId)
    .eq("provider_conversation_id", enderecoDoCliente)
    .limit(1)
    .maybeSingle();
  if (!conversa) return null;
  const { data } = await admin
    .from("messages")
    .select("metadata")
    .eq("organization_id", organizationId)
    .eq("conversation_id", (conversa as { id: string }).id)
    .eq("direction", "inbound")
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const e = ((data as { metadata?: { email?: Record<string, unknown> } } | null)?.metadata?.email ?? {}) as {
    assunto?: string;
    message_id?: string | null;
    references?: string[];
  };
  return { assunto: e.assunto ?? null, messageId: e.message_id ?? null, references: e.references ?? [] };
}

export function assuntoDaResposta(assunto: string | null): string {
  const a = (assunto ?? "").trim();
  if (!a) return "Atendimento";
  return /^re:/i.test(a) ? a : `Re: ${a}`;
}

export const emailAdapter: ChannelAdapter = {
  provider: CHANNEL_PROVIDER_EMAIL,
  resolveRecipient: (input) => (input.isGroup ? null : "provider-thread"),
  isConfigured: () => true,
  async checkHealth(input) {
    const caixa = await caixaPeloEndereco(createAdminClient(), input.organizationId, input.sessionRef);
    if (!caixa) return { reachable: true, status: "FAILED", detail: "caixa_indisponivel" };
    return caixa.config.erro
      ? { reachable: true, status: "FAILED", detail: "email_leitura_falhou" }
      : { reachable: true, status: "WORKING", detail: null };
  },
  async send(envelope) {
    const destino = envelope.providerConversationId?.trim().toLowerCase();
    if (!destino || !destino.includes("@")) throw new Error("email_sem_destinatario");
    const caixa = await caixaPeloEndereco(createAdminClient(), envelope.organizationId, envelope.sessionRef);
    if (!caixa) throw new Error("email_caixa_indisponivel");
    // Mesma régua da leitura, antes de abrir a conexão de envio.
    const recusa = await motivoDaRecusaDosServidores(caixa.config);
    if (recusa) throw new Error(`email_servidor_recusado: ${recusa}`);
    const anterior = await ultimoEmailDoCliente(envelope.organizationId, caixa.id, destino);
    await envelope.beforeSend?.();
    const fio = anterior?.messageId ? [...anterior.references, anterior.messageId] : [];
    // O anexo é baixado AQUI, salto a salto e com teto (`buscarMidiaExterna`),
    // e vai ao nodemailer como conteúdo pronto. Entregue como `href`, o
    // nodemailer o buscaria sozinho, seguindo redirecionamento sem guarda
    // nenhuma, e o que viesse da rede interna sairia por e-mail.
    const anexo = envelope.media?.url ? await buscarMidiaExterna(envelope.media.url) : null;
    const info = await transporteSmtp(caixa.config, caixa.senha).sendMail({
      from: { name: caixa.config.nome, address: caixa.endereco },
      to: destino,
      subject: assuntoDaResposta(anterior?.assunto ?? null),
      // Nenhuma parte da mensagem é buscada por URL nem lida do disco pelo
      // nodemailer: um `href` ou `path` esquecido vira erro, não busca.
      disableUrlAccess: true,
      disableFileAccess: true,
      text: envelope.body ?? envelope.media?.caption ?? "",
      ...(anterior?.messageId ? { inReplyTo: anterior.messageId, references: fio } : {}),
      ...(anexo && envelope.media
        ? {
            attachments: [
              {
                filename: envelope.media.filename ?? "arquivo",
                content: anexo.buffer,
                contentType: envelope.media.mime,
              },
            ],
          }
        : {}),
    });
    return { externalId: `email:${info.messageId}` };
  },
  codes: {
    notConfigured: "email_not_configured",
    sendFailed: "email_error",
    unknownError: "email_unknown",
  },
};
