/**
 * O par token↔gclid: criado no clique da landing page, consumido quando a
 * mensagem do WhatsApp chega com o token no texto.
 *
 * Mora aqui — dentro de `lib/plataformas-de-anuncio/google/` — e não em
 * `lib/leads/`, porque o DADO é específico do Google: o `gclid` é o clique de
 * pesquisa paga, e a Meta não precisa dele (o clique-para-WhatsApp dela chega
 * com `ctwa_clid` nativo no `referral`/`contextInfo`). Nomear "google" aqui é
 * legítimo pela mesma razão que `meta/conversions.ts` nomeia "meta" — esta
 * pasta é a segunda fronteira que `lib/plataformas-de-anuncio/types.ts`
 * declara, e dentro dela nomear a plataforma é o ponto, não a exceção.
 *
 * O MECANISMO do token curto (alfabeto, tamanho, retentativa em colisão) não
 * mora mais aqui: ele é o mesmo para a captura de UTM da Meta e subiu para
 * `../captura-de-clique.ts`. O que fica neste arquivo é o que é do Google — o
 * `gclid` e o casamento dele com o contato.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { utmsDe } from "@/lib/leads/toques";
import { logger } from "@/lib/logger";
import { criarClickRef as criarClickRefNaTabela, type ClickRefCriado } from "../captura-de-clique";

import { lerIdentificadoresGoogle, type IdentificadoresGoogle } from "./identificadores";

export type { ClickRefCriado };

/** Cria o par token↔gclid. */
export async function criarClickRef(
  admin: SupabaseClient,
  organizationId: string,
  clique: string | IdentificadoresGoogle,
  queryRaw: Record<string, string>,
): Promise<ClickRefCriado | null> {
  const ids = lerIdentificadoresGoogle(typeof clique === "string" ? { gclid: clique } : clique);
  if (!ids) return null;
  return criarClickRefNaTabela(admin, "google_ads_click_refs", organizationId, {
    gclid: ids.gclid ?? null,
    gbraid: ids.gbraid ?? null,
    wbraid: ids.wbraid ?? null,
    query_raw: queryRaw,
  });
}

/**
 * O clique casado: os identificadores e, desde o Bloco 5.2 do Nautilus, as UTMs
 * da aterrissagem (`query_raw`), o link rastreável e a hora do clique, que viram
 * o toque do contato. Os três extras só aparecem quando existem.
 */
export type ClickRefCasado = IdentificadoresGoogle & {
  utm?: Record<string, string>;
  linkId?: string;
  clicadoEm?: string;
};

/**
 * Casa um token com um contato — a UPDATE condicional que garante que um
 * clique só é consumido UMA vez. `matched_at is null` no WHERE é a trava:
 * duas mensagens com o mesmo token (replay, ou o mesmo texto reencaminhado)
 * só uma ganha a linha, e a segunda simplesmente não encontra o que atualizar.
 */
export async function casarClickRef(
  admin: SupabaseClient,
  organizationId: string,
  token: string,
  contactId: string,
): Promise<ClickRefCasado | null> {
  const { data, error } = await admin
    .from("google_ads_click_refs")
    .update({ matched_at: new Date().toISOString(), contact_id: contactId })
    .eq("organization_id", organizationId)
    .eq("token", token)
    .is("matched_at", null)
    .select("gclid, gbraid, wbraid, query_raw, tracking_link_id, created_at")
    .maybeSingle();

  if (error) {
    logger.error("[google-ads.captura-de-clique] update de match falhou", {
      organizationId,
      codigo: error.code,
      detalhe: error.message,
    });
    return null;
  }
  if (!data) return null;
  const linha = data as Record<string, unknown>;
  const ids = lerIdentificadoresGoogle({
    ...(linha.gclid ? { gclid: linha.gclid } : {}),
    ...(linha.gbraid ? { gbraid: linha.gbraid } : {}),
    ...(linha.wbraid ? { wbraid: linha.wbraid } : {}),
  });
  if (!ids) return null;
  const utm =
    linha.query_raw && typeof linha.query_raw === "object"
      ? utmsDe(linha.query_raw as Record<string, unknown>)
      : {};
  return {
    ...ids,
    ...(Object.keys(utm).length ? { utm } : {}),
    ...(typeof linha.tracking_link_id === "string" ? { linkId: linha.tracking_link_id } : {}),
    ...(typeof linha.created_at === "string" ? { clicadoEm: linha.created_at } : {}),
  };
}
