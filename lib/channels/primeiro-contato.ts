/**
 * NAUTILUS (P7, decisão do Vinicius em 02/11/2026): o envio AUTOMÁTICO não abre
 * conversa pelo WhatsApp não oficial.
 *
 * Follow-up e recuperação de lead só mandam WhatsApp por número com risco de
 * banimento (WAHA) para quem já escreveu para a empresa alguma vez. Base fria
 * recebe e-mail ou, no WhatsApp, só modelo aprovado pela API oficial. Mandar
 * texto livre para quem nunca conversou é o que derruba o número, e a decisão é
 * que o CRM não faz isso sozinho.
 *
 * Fora do alcance, de propósito: a pessoa da equipe escrevendo pela tela (decide
 * ela) e a campanha (regra própria, em `lib/campanhas`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { canalTemRiscoDeBanimento } from "./capabilities";

/** Quem é envio automático para a P7: um passo de follow-up ou da recuperação. */
export function ehEnvioAutomaticoDeFluxo(contexto: { enrollmentId?: string; recuperacaoId?: string } | undefined): boolean {
  return Boolean(contexto?.enrollmentId || contexto?.recuperacaoId);
}

/** A regra, pura: recusa só quando os três valem ao mesmo tempo. */
export function recusaPrimeiroContato(args: {
  automatico: boolean;
  provider: string | null | undefined;
  jaConversou: boolean;
}): boolean {
  return args.automatico && canalTemRiscoDeBanimento(args.provider) && !args.jaConversou;
}

/** O contato já mandou alguma mensagem para a empresa, por qualquer conversa? */
export async function contatoJaConversou(
  supabase: SupabaseClient,
  organizationId: string,
  contactId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("messages")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .eq("direction", "inbound")
    .limit(1);
  // Na dúvida, não abre conversa: leitura que falha conta como "nunca conversou".
  if (error) return false;
  return (data ?? []).length > 0;
}
