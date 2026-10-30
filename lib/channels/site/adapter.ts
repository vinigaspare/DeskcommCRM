/**
 * NAUTILUS: O ADAPTADOR DO CHAT DO SITE.
 *
 * O visitante conversa num widget no site da empresa, e o widget BUSCA as
 * mensagens da conversa pela rota pública `/api/v1/webhooks/site/[chave]`. Não
 * existe transporte a chamar: quando o `sendMessageHandler` chega aqui, a linha
 * da mensagem já está gravada, e "enviar" é só confirmar e dar um identificador
 * externo. É o que faz a resposta do atendente e a do agente chegarem ao
 * visitante pelo caminho de sempre, com as mesmas regras de envio.
 */
import { randomUUID } from "node:crypto";

import { CHANNEL_PROVIDER_SITE } from "../capabilities";
import type { ChannelAdapter } from "../types";

/** O destinatário é a própria conversa: o widget lê por ela. */
const DESTINO_DO_SITE = "site-visitor";

export const siteAdapter: ChannelAdapter = {
  provider: CHANNEL_PROVIDER_SITE,
  resolveRecipient: (input) => (input.isGroup ? null : DESTINO_DO_SITE),
  isConfigured: () => true,
  // Sem transporte externo, não há o que cair: o canal está no ar enquanto o
  // próprio CRM estiver.
  async checkHealth() {
    return { reachable: true, status: "WORKING", detail: null };
  },
  async send(envelope) {
    await envelope.beforeSend?.();
    return { externalId: `site:${randomUUID()}` };
  },
  codes: {
    notConfigured: "site_not_configured",
    sendFailed: "site_error",
    unknownError: "site_unknown",
  },
};
