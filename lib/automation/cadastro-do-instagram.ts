/**
 * NAUTILUS: O CADASTRO QUE VEIO DE UMA DM DO INSTAGRAM (Fase 6 do plano).
 *
 * A pessoa toca no botão de link de uma DM da automação, o link rastreado leva
 * o código do clique em `mdm` para a página, e o cadastro feito lá volta pela
 * fonte de formulário (`/api/v1/webhooks/in/<token>`) com esse `mdm`. Antes de a
 * rota procurar o contato pelo telefone, o telefone e o e-mail do cadastro são
 * gravados no contato do Instagram que clicou (só onde ele ainda não tem). Assim
 * a procura acha esse contato e o lead nasce nele, com o @, em vez de nascer um
 * contato novo sem Instagram.
 *
 * Nada aqui decide a criação do lead: sem código válido, de outra empresa, ou
 * com o telefone já em outro contato, segue tudo como antes.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import { lerCodigoDoClique } from "./link-rastreado";

export async function juntarCadastroAoInstagram(
  admin: SupabaseClient,
  organizationId: string,
  payload: Record<string, unknown>,
  dados: { phone: string | null; email: string | null },
): Promise<string | null> {
  const cliqueId = lerCodigoDoClique(payload.mdm);
  if (!cliqueId) return null;
  const { data: clique } = await admin
    .from("cliques_em_links")
    .select("contact_id")
    .eq("organization_id", organizationId)
    .eq("id", cliqueId)
    .maybeSingle();
  const contatoId = (clique as { contact_id: string | null } | null)?.contact_id;
  if (!contatoId) return null;
  const { data: contato } = await admin
    .from("contacts")
    .select("id, phone_number, email, social_identity")
    .eq("organization_id", organizationId)
    .eq("id", contatoId)
    .is("is_merged_into", null)
    .maybeSingle();
  const c = contato as { id: string; phone_number: string | null; email: string | null; social_identity: string | null } | null;
  if (!c?.social_identity) return null;
  const patch: Record<string, string> = {};
  if (!c.phone_number && dados.phone) patch.phone_number = dados.phone;
  if (!c.email && dados.email) patch.email = dados.email;
  if (Object.keys(patch).length === 0) return c.id;
  const { error } = await admin.from("contacts").update(patch).eq("organization_id", organizationId).eq("id", c.id);
  if (error) {
    // 23505 = o telefone ou o e-mail já é de outro contato: o lead segue para
    // ele, como antes; juntar dois contatos é decisão de quem opera.
    logger.info("[cadastro-do-instagram] dados não juntados ao contato do Instagram", {
      organization_id: organizationId,
      contact_id: c.id,
      codigo: error.code,
    });
    return null;
  }
  return c.id;
}
