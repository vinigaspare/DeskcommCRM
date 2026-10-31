/**
 * NAUTILUS: QUANDO A CONTA SAI PELO LADO DA META — cancelou a autorização no
 * Instagram ou pediu a exclusão dos dados.
 *
 * O pedido chega assinado (`signed_request`) e traz o id do login, que pode ser
 * o da conta ou o id que o login deu ao app; a busca aceita os dois. A sessão é
 * arquivada e o token apagado. As conversas ficam: são da empresa, e quem
 * apaga dados de contato é o fluxo da LGPD.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { CHANNEL_PROVIDER_INSTAGRAM } from "../capabilities";
import { fecharAvisoDePausaDoCanalArquivado } from "../central-de-pausa";

export async function arquivarContaPelaMeta(admin: SupabaseClient, idDoLogin: string): Promise<number> {
  if (!/^\d+$/.test(idDoLogin)) return 0;
  const { data } = await admin
    .from("channel_sessions")
    .update({
      archived_at: new Date().toISOString(),
      status: "STOPPED",
      status_reason: "instagram_autorizacao_cancelada",
      instagram_token_encrypted: null,
    })
    .eq("provider", CHANNEL_PROVIDER_INSTAGRAM)
    .is("archived_at", null)
    .or(`instagram_account_id.eq.${idDoLogin},metadata->instagram->>idDoLogin.eq.${idDoLogin}`)
    .select("id, organization_id");
  const arquivadas = (data ?? []) as { id: string; organization_id: string }[];
  // Canal pausado e depois desligado pela Meta não deixa o aviso de pausa aberto (#2389).
  for (const linha of arquivadas) await fecharAvisoDePausaDoCanalArquivado(admin, linha);
  return arquivadas.length;
}
