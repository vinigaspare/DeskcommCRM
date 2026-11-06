import { createClient } from "@/lib/supabase/server";

/**
 * A proposta está ao alcance de quem pediu?
 *
 * As rotas que montam documento e prévia leem com a chave de serviço, que ignora a
 * RLS, e o papel sozinho não diz nada sobre o negócio: um atendente pode ter papel
 * para ver proposta e não enxergar aquele negócio. Quem responde é a policy de
 * `crm_proposals`, pela sessão, para a regra ter um lugar só. Falha de leitura
 * responde `false`: fica de fora quem não deu para confirmar.
 */
export async function propostaVisivelNaSessao(organizationId: string, propostaId: string): Promise<boolean> {
  const sessao = await createClient();
  const { data, error } = await sessao
    .from("crm_proposals")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("id", propostaId)
    .maybeSingle();
  return !error && data !== null;
}
