/**
 * NAUTILUS: O CHAT DO SITE PARADO PARA UM CONTATO.
 *
 * O formulário do widget não pede prova de posse do telefone nem do e-mail. Quando
 * o visitante digita os dados de uma ficha que já existia, a conversa continua
 * ligada a ela (a equipe vê tudo junto), mas o pedido de parar que vem DESSE
 * visitante não fala pela ficha inteira: ele para só o chat do site daquele
 * contato, sem gravar `is_blocked`, sem encerrar negócio nem demanda.
 *
 * A marca mora nas linhas de `site_chat_visitors` da conversa (`parado_em`,
 * migration 9949). Quem lê:
 *   - o formulário, que recusa abrir o chat de novo para o contato parado;
 *   - a entrada do visitante, que grava a mensagem e não dispara efeito;
 *   - o envio (`sendMessageHandler`), que recusa responder na conversa do site
 *     parada, venha da equipe, da automação ou da IA.
 *
 * Arquivo próprio, sem importar `pos-entrada`, porque o handler de envio o importa.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { ApiError } from "@/lib/api/types";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

export const MENSAGEM_DO_CHAT_PARADO = "O visitante pediu para parar o chat do site. Nada foi enviado.";

/**
 * A recusa do envio numa conversa do site parada.
 *
 * `terminal`: tentar de novo dá o mesmo resultado, e a fila do agente encerra o
 * job sem tratá-lo como opt-out do contato. Um 403 comum vira veto do contato no
 * agente (`send-ledger`), que cancela os follow-ups de todos os canais, e o
 * pedido deste visitante só vale para o chat do site.
 */
export class ChatDoSiteParadoError extends ApiError {
  readonly terminal = true as const;
  constructor(requestId: string, idioma: Idioma = "pt-BR") {
    super(403, "forbidden", { motivo: "chat_do_site_parado" }, requestId, traduzir(MENSAGEM_DO_CHAT_PARADO, idioma));
    this.name = "ChatDoSiteParadoError";
  }
}

export type AlvoDaParada =
  | { conversationId: string }
  | { channelSessionId: string; contactId: string };

/**
 * O chat do site está parado para este contato? Erro de leitura lança: quem
 * chama decide, e no envio a dúvida não pode deixar a mensagem sair.
 */
export async function chatDoSiteParado(
  admin: SupabaseClient,
  organizationId: string,
  alvo: AlvoDaParada,
): Promise<boolean> {
  let q = admin
    .from("site_chat_visitors")
    .select("id")
    .eq("organization_id", organizationId)
    .not("parado_em", "is", null);
  q =
    "conversationId" in alvo
      ? q.eq("conversation_id", alvo.conversationId)
      : q.eq("channel_session_id", alvo.channelSessionId).eq("contact_id", alvo.contactId);
  const { data, error } = await q.limit(1);
  if (error) throw new Error(`chat_do_site_parado_indisponivel: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Para o chat do site da conversa: todas as linhas de visitante dela ganham `parado_em`. */
export async function pararChatDoSite(
  admin: SupabaseClient,
  organizationId: string,
  conversationId: string,
): Promise<void> {
  const { error } = await admin
    .from("site_chat_visitors")
    .update({ parado_em: new Date().toISOString() })
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .is("parado_em", null);
  if (error) throw new Error(`chat_do_site_parada_falhou: ${error.message}`);
}
