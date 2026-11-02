/**
 * NAUTILUS (6.3 do pós-virada): o toque da recuperação não distribui conversa.
 *
 * Mesmo desenho da resposta de campanha (6.2, `lib/campanhas/resposta-no-rodizio.ts`):
 * o envio abre a conversa sem dono e pediria o rodízio na hora, entregando a um
 * atendente uma conversa em que ninguém respondeu. Enquanto o contato não
 * escreveu depois do último toque, o rodízio espera; quem pede de novo é a
 * resposta (`respostaDaRecuperacao`).
 *
 * Falha de leitura devolve `false`: o rodízio segue como sempre.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export async function aguardaRespostaDaRecuperacao(
  admin: Pick<SupabaseClient, "from">,
  entrada: { organizationId: string; contactId: string | null; ultimaEntradaEm: string | null },
): Promise<boolean> {
  if (!entrada.contactId) return false;
  const { data, error } = await admin
    .from("lead_recoveries")
    .select("ultimo_toque_em")
    .eq("organization_id", entrada.organizationId)
    .eq("contact_id", entrada.contactId)
    .eq("situacao", "ativa")
    .not("ultimo_toque_em", "is", null)
    .order("ultimo_toque_em", { ascending: false })
    .limit(1);
  if (error || !data || data.length === 0) return false;
  const toque = new Date((data[0] as { ultimo_toque_em: string }).ultimo_toque_em).getTime();
  const entrada_ = entrada.ultimaEntradaEm ? new Date(entrada.ultimaEntradaEm).getTime() : null;
  return entrada_ === null || entrada_ < toque;
}
