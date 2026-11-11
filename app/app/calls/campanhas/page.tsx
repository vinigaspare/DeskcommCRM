import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";

import { CampanhasDeLigacao, type FunilParaEscolher } from "./_client";

export const dynamic = "force-dynamic";

/** NAUTILUS (6.6, parte 2): campanhas de ligação da IA. Gerente para cima, como a rota. */
export default async function CampanhasDeLigacaoPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) redirect("/403");

  const supabase = await createClient();
  const [{ data: funis }, { data: etapas }] = await Promise.all([
    supabase
      .from("crm_pipelines")
      .select("id, name")
      .eq("organization_id", activeOrg.orgId)
      .eq("is_archived", false)
      .order("position", { ascending: true }),
    supabase
      .from("crm_stages")
      .select("id, name, pipeline_id, position")
      .eq("organization_id", activeOrg.orgId)
      .order("position", { ascending: true }),
  ]);
  const lista: FunilParaEscolher[] = ((funis ?? []) as Array<{ id: string; name: string }>).map((f) => ({
    id: f.id,
    nome: f.name,
    etapas: ((etapas ?? []) as Array<{ id: string; name: string; pipeline_id: string }>)
      .filter((e) => e.pipeline_id === f.id)
      .map((e) => ({ id: e.id, nome: e.name })),
  }));
  return <CampanhasDeLigacao funis={lista} />;
}
