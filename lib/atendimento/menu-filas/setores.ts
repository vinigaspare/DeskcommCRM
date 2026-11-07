/**
 * Os setores da empresa com a contagem de quem pode receber conversa neles. É a
 * mesma régua do rodízio e da aba Setores: vínculo ativo e papel de atendimento.
 * `organization_id` filtrado à mão: quem chama usa o client de service role.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { SetorDoMenu } from "./config";

export async function setoresDoMenu(admin: SupabaseClient, organizationId: string): Promise<SetorDoMenu[]> {
  const [setores, membros, ativos] = await Promise.all([
    admin.from("attendant_sectors").select("id, name").eq("organization_id", organizationId).order("name"),
    admin.from("attendant_sector_members").select("sector_id, user_id").eq("organization_id", organizationId),
    admin
      .from("user_organizations")
      .select("user_id")
      .eq("organization_id", organizationId)
      .is("revoked_at", null)
      .in("role", ["agent", "manager", "admin"]),
  ]);
  const erro = setores.error ?? membros.error ?? ativos.error;
  if (erro) throw new Error(`menu: setores: ${erro.message}`);

  const quemAtende = new Set(((ativos.data ?? []) as Array<{ user_id: string }>).map((a) => a.user_id));
  const contagem = new Map<string, number>();
  for (const m of (membros.data ?? []) as Array<{ sector_id: string; user_id: string }>) {
    if (quemAtende.has(m.user_id)) contagem.set(m.sector_id, (contagem.get(m.sector_id) ?? 0) + 1);
  }
  return ((setores.data ?? []) as Array<{ id: string; name: string }>).map((s) => ({
    id: s.id,
    name: s.name,
    membrosAtivos: contagem.get(s.id) ?? 0,
  }));
}
