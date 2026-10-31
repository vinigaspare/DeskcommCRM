import type { SupabaseClient } from "@supabase/supabase-js";

import {
  arrobaDoContato,
  arrobaPodeTestar,
  lerArrobasDeTeste,
  lerNumerosDeTeste,
  numeroPodeTestar,
  preGoLiveAtivo,
} from "./pre-go-live";

export type DecisaoPreGoLive =
  | { ativo: false; permite: true; motivo: "fora_do_pre_go_live" }
  | { ativo: true; permite: true; motivo: "numero_de_teste" }
  | { ativo: true; permite: false; motivo: "fora_da_lista_de_teste" };

/**
 * Guarda para caminhos proativos que ainda não têm conversa. O gate normal
 * decide sobre uma conversa; uma automação de primeiro contato precisa fazer
 * esta checagem ANTES de gastar tokens e antes de criar o thread.
 */
export async function decidirPreGoLiveDoCanalViaSupabase(
  admin: SupabaseClient,
  input: {
    organizationId: string;
    channelSessionId: string;
    contactPhoneNumber: string;
    /** Nautilus (9914): com o contato, o @ do Instagram também conta como testador. */
    contactId?: string | null;
  },
): Promise<DecisaoPreGoLive> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select("metadata")
    .eq("organization_id", input.organizationId)
    .eq("id", input.channelSessionId)
    .maybeSingle();

  if (error) throw new Error(`pre-go-live: leitura do canal falhou — ${error.message}`);
  if (!data) throw new Error("pre-go-live: canal não encontrado");

  const metadata = (data as { metadata: unknown }).metadata;
  if (!preGoLiveAtivo(metadata)) {
    return { ativo: false, permite: true, motivo: "fora_do_pre_go_live" };
  }
  if (numeroPodeTestar(input.contactPhoneNumber, lerNumerosDeTeste(metadata))) {
    return { ativo: true, permite: true, motivo: "numero_de_teste" };
  }
  const arrobas = lerArrobasDeTeste(metadata);
  if (arrobas.length > 0 && input.contactId) {
    const { data: contato, error: erroDoContato } = await admin
      .from("contacts")
      .select("source_metadata")
      .eq("organization_id", input.organizationId)
      .eq("id", input.contactId)
      .maybeSingle();
    if (erroDoContato) throw new Error(`pre-go-live: leitura do contato falhou — ${erroDoContato.message}`);
    if (arrobaPodeTestar(arrobaDoContato((contato as { source_metadata: unknown } | null)?.source_metadata), arrobas)) {
      return { ativo: true, permite: true, motivo: "numero_de_teste" };
    }
  }
  return { ativo: true, permite: false, motivo: "fora_da_lista_de_teste" };
}
