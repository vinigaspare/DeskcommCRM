/**
 * Consentimento de rastreio (Nautilus, P6 do plano do pós-virada).
 *
 * O script v2 do site manda `consentimento_marketing=sim|nao` quando o site deu
 * um sinal (modo de consentimento do Google ou `NautilusRastreio.consentir`).
 * Este módulo transforma o sinal em dado do contato e é a leitura única que os
 * envios para as plataformas consultam: quem recusou não vai para plataforma
 * nenhuma.
 *
 * Não é o `contacts.consent` (aceite de mensagem de marketing, por finalidade):
 * recusar cookie de anúncio no site não é pedir para não receber mensagem, e
 * misturar os dois calaria campanha de quem nunca pediu isso. Mora em
 * `source_metadata.rastreio_consentimento`, que a anonimização já apaga.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { recusouNoEnvio } from "@/lib/webhooks/inbound";

/** Tudo o que identifica a pessoa numa plataforma de anúncio. Some quando ela recusa. */
export const IDENTIFICADORES_DE_ANUNCIO = [
  "fbclid",
  "fbc",
  "fbp",
  "gclid",
  "gbraid",
  "wbraid",
  "ttclid",
  "ttp",
  "msclkid",
  "li_fat_id",
  "nautilus_toques",
] as const;

export type ConsentimentoDeRastreio = "aceito" | "recusado";

/**
 * O `source_metadata` do envio com o sinal do site aplicado: o campo cru
 * `consentimento_marketing` vira `rastreio_consentimento` (+ a hora), e a recusa
 * leva embora os identificadores que tiverem vindo mesmo assim.
 * Sem sinal, devolve o mesmo objeto: o site não disse nada e nada muda.
 */
export function aplicarConsentimentoDoRastreio(
  metadata: Record<string, string>,
  agora: Date = new Date(),
): Record<string, string> {
  const sinal = metadata.consentimento_marketing;
  if (typeof sinal !== "string" || sinal.trim() === "") return metadata;
  const recusou = recusouNoEnvio(metadata);
  const out: Record<string, string> = { ...metadata };
  delete out.consentimento_marketing;
  if (recusou) for (const chave of IDENTIFICADORES_DE_ANUNCIO) delete out[chave];
  out.rastreio_consentimento = recusou ? "recusado" : "aceito";
  out.rastreio_consentimento_em = agora.toISOString();
  return out;
}

/** O que o envio decidiu, ou `null` quando o site não deu sinal. */
export function consentimentoDoEnvio(
  metadata: Record<string, string>,
): ConsentimentoDeRastreio | null {
  const valor = metadata.rastreio_consentimento;
  return valor === "aceito" || valor === "recusado" ? valor : null;
}

/** A leitura que os envios para as plataformas fazem antes de mandar qualquer evento. */
export function recusouRastreio(sourceMetadata: unknown): boolean {
  return (
    !!sourceMetadata &&
    typeof sourceMetadata === "object" &&
    !Array.isArray(sourceMetadata) &&
    (sourceMetadata as Record<string, unknown>).rastreio_consentimento === "recusado"
  );
}

/**
 * Grava a decisão num contato que JÁ existia (o contato novo já nasce com ela no
 * INSERT). A decisão mais recente vale: quem aceitou e depois recusou passa a
 * recusado, e o inverso também. Falha fica no log e não derruba a captação.
 */
export async function gravarConsentimentoDoRastreio(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
  decisao: ConsentimentoDeRastreio,
  em: string,
): Promise<void> {
  const { data, error } = await admin
    .from("contacts")
    .select("source_metadata")
    .eq("organization_id", organizationId)
    .eq("id", contactId)
    .maybeSingle();
  if (error || !data) {
    if (error)
      logger.error("[consentimento-de-rastreio] leitura do contato falhou", {
        organizationId,
        contactId,
        detalhe: error.message.slice(0, 200),
      });
    return;
  }
  const atual =
    data.source_metadata && typeof data.source_metadata === "object"
      ? (data.source_metadata as Record<string, unknown>)
      : {};
  if (atual.rastreio_consentimento === decisao) return;
  const { error: erroGravacao } = await admin
    .from("contacts")
    .update({
      source_metadata: { ...atual, rastreio_consentimento: decisao, rastreio_consentimento_em: em },
    })
    .eq("organization_id", organizationId)
    .eq("id", contactId);
  if (erroGravacao)
    logger.error("[consentimento-de-rastreio] gravação falhou", {
      organizationId,
      contactId,
      detalhe: erroGravacao.message.slice(0, 200),
    });
}
