/**
 * NAUTILUS: O ADAPTADOR DO INSTAGRAM — a resposta sai pelo Direct da conta.
 *
 * O destinatário é o id que o Instagram deu a quem escreveu, guardado como fio
 * da conversa (`provider_conversation_id`, gravado pela entrada). Texto livre
 * só nas 24 h desde a última mensagem da pessoa: a capability diz isso à Inbox
 * antes, e a recusa da Meta (código 10, subcódigo 2534022) vira erro próprio.
 */
import { createAdminClient } from "@/lib/supabase/admin";

import { CHANNEL_PROVIDER_INSTAGRAM } from "../capabilities";
import type { ChannelAdapter } from "../types";
import { enviarMensagem, ErroDoInstagram, lerConta, type AnexoDeSaida } from "./api";
import { contaDaEmpresa } from "./conta";
import { idExternoDoInstagram } from "./ids";

export function tipoDoAnexo(mime: string): AnexoDeSaida["tipo"] {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "file";
}

function traduzirErro(err: unknown): never {
  if (err instanceof ErroDoInstagram) {
    if (err.foraDaJanela) throw new Error("instagram_fora_da_janela_de_24h");
    if (err.tokenMorto) throw new Error("instagram_token_invalido");
  }
  throw err;
}

export const instagramAdapter: ChannelAdapter = {
  provider: CHANNEL_PROVIDER_INSTAGRAM,
  resolveRecipient: (input) => (input.isGroup ? null : "provider-thread"),
  isConfigured: () => true,
  async checkHealth(input) {
    const conta = await contaDaEmpresa(createAdminClient(), input.organizationId, input.sessionRef);
    if (!conta) return { reachable: true, status: "FAILED", detail: "instagram_conta_indisponivel" };
    try {
      await lerConta(conta.token);
      return { reachable: true, status: "WORKING", detail: null };
    } catch (err) {
      if (err instanceof ErroDoInstagram && err.tokenMorto) {
        return { reachable: true, status: "FAILED", detail: "instagram_token_invalido" };
      }
      return { reachable: false, status: "WORKING", detail: "instagram_meta_instavel" };
    }
  },
  async send(envelope) {
    const destino = envelope.providerConversationId?.trim();
    if (!destino) throw new Error("instagram_sem_destinatario");
    const conta = await contaDaEmpresa(createAdminClient(), envelope.organizationId, envelope.sessionRef);
    if (!conta) throw new Error("instagram_conta_indisponivel");
    await envelope.beforeSend?.();
    try {
      // Mídia com legenda vira duas mensagens: o Direct não tem legenda em anexo.
      let ultimo: string | null = null;
      if (envelope.media?.url) {
        ultimo = await enviarMensagem(conta.token, destino, {
          anexo: { tipo: tipoDoAnexo(envelope.media.mime), url: envelope.media.url },
        });
      }
      const texto = (envelope.body ?? envelope.media?.caption ?? "").trim();
      if (texto) ultimo = await enviarMensagem(conta.token, destino, { texto });
      if (!ultimo) throw new Error("instagram_mensagem_vazia");
      return { externalId: idExternoDoInstagram(ultimo) };
    } catch (err) {
      traduzirErro(err);
    }
  },
  codes: {
    notConfigured: "instagram_not_configured",
    sendFailed: "instagram_error",
    unknownError: "instagram_unknown",
  },
};
