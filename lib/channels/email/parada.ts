/**
 * NAUTILUS: O E-MAIL PARADO PARA UMA CONVERSA.
 *
 * O From de um e-mail é escrito por quem manda. Quando o servidor que recebeu não
 * aprovou o domínio do remetente (SPF, DKIM e DMARC sem pass, lidos em
 * `Authentication-Results`), nada prova que a mensagem veio de quem a ficha diz.
 * É o mesmo caso do visitante do chat do site sem prova de posse (migration 9949,
 * `lib/channels/site/parada.ts`): a mensagem entra na ficha do endereço, mas o
 * pedido de parar dela não fala pela ficha inteira. Ele para só o e-mail desta
 * conversa, sem gravar `is_blocked`, sem encerrar negócio nem demanda.
 *
 * A marca mora em `conversations.email_parado_em` (migration 9952). Quem lê:
 *   - a entrada do e-mail, que grava a mensagem e não dispara efeito;
 *   - o envio (`sendMessageHandler`), que recusa responder pela conversa de e-mail
 *     parada, venha da equipe, da automação ou da IA;
 *   - a Inbox, que mostra a parada e deixa quem gerencia reabrir.
 *
 * Arquivo próprio, sem importar `pos-entrada`, porque o handler de envio o importa.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { ApiError } from "@/lib/api/types";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

export const MENSAGEM_DO_EMAIL_PARADO =
  "O remetente pediu para parar o e-mail desta conversa. Nada foi enviado.";

/**
 * A recusa do envio numa conversa de e-mail parada.
 *
 * `terminal`: tentar de novo dá o mesmo resultado, e a fila do agente encerra o
 * job sem tratá-lo como opt-out do contato. Um 403 comum vira veto do contato no
 * agente (`send-ledger`), que cancela os follow-ups de todos os canais, e este
 * pedido só vale para o e-mail desta conversa.
 */
export class EmailParadoError extends ApiError {
  readonly terminal = true as const;
  constructor(requestId: string, idioma: Idioma = "pt-BR") {
    super(403, "forbidden", { motivo: "email_parado" }, requestId, traduzir(MENSAGEM_DO_EMAIL_PARADO, idioma));
    this.name = "EmailParadoError";
  }
}

/**
 * Quando o e-mail desta conversa parou, ou `null`. Erro de leitura lança: quem
 * chama decide, e no envio a dúvida não pode deixar a mensagem sair.
 */
export async function emailParadoEm(
  admin: SupabaseClient,
  organizationId: string,
  conversationId: string,
): Promise<string | null> {
  const { data, error } = await admin
    .from("conversations")
    .select("email_parado_em")
    .eq("organization_id", organizationId)
    .eq("id", conversationId)
    .maybeSingle();
  if (error) throw new Error(`email_parado_indisponivel: ${error.message}`);
  return (data as { email_parado_em: string | null } | null)?.email_parado_em ?? null;
}

/** Para o e-mail da conversa. Não mexe na ficha. */
export async function pararEmailDaConversa(
  admin: SupabaseClient,
  organizationId: string,
  conversationId: string,
): Promise<void> {
  const { error } = await admin
    .from("conversations")
    .update({ email_parado_em: new Date().toISOString() })
    .eq("organization_id", organizationId)
    .eq("id", conversationId)
    .is("email_parado_em", null);
  if (error) throw new Error(`email_parada_falhou: ${error.message}`);
}
