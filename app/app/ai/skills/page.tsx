import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { temPonteiroCanonico } from "@/lib/ai/skills/ponteiro-canonico";
import { temVersaoNovaNoCatalogo } from "@/lib/ai/skills/versao-nova-catalogo";
import { compararSkill, type ComparativoEntrada } from "@/lib/ai/skills/comparativo";
import type { SkillsState } from "@/hooks/ai/useSkills";
import { traduzir } from "@/lib/i18n/dicionario";
import { SkillsClient } from "./_client";

export const dynamic = "force-dynamic";

export default async function SkillsPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");

  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }

  const admin = createAdminClient();

  const [{ data: orgPointers }, { data: platformPointers }] = await Promise.all([
    admin.from("skill_pointers").select("name, version_id, updated_at").eq("organization_id", activeOrg.orgId),
    admin.from("skill_pointers").select("name, version_id").is("organization_id", null),
  ]);

  const orgRows = (orgPointers ?? []).filter(temPonteiroCanonico);
  const platformRows = (platformPointers ?? []).filter(temPonteiroCanonico);
  const versionIds = [...new Set([...orgRows, ...platformRows].map((p) => p.version_id))];

  const { data: versionsRaw } =
    versionIds.length > 0
      ? await admin
          .from("skill_versions")
          .select("id, description, body, matcher, forked_from_version_id")
          .in("id", versionIds)
      : { data: [] };
  const versionById = new Map((versionsRaw ?? []).map((v) => [v.id, v]));

  // Mesma régua do GET /api/v1/ai/skills (temVersaoNovaNoCatalogo), por name,
  // para o aviso de versão nova vir pronto no primeiro paint (SSR) — não só
  // depois do refetch da rota.
  const platformVersionByName = new Map(platformRows.map((p) => [p.name, p.version_id]));

  const installed: SkillsState["installed"] = orgRows.map((p) => {
    const v = versionById.get(p.version_id);
    const forked = v?.forked_from_version_id;
    const plataforma = platformVersionByName.get(p.name);
    const versaoNova = temVersaoNovaNoCatalogo(forked, plataforma);
    // Comparativo (o que mudou) entre a cópia da org e a versão atual do catálogo —
    // mesma régua do GET /api/v1/ai/skills, para vir pronto no primeiro paint (SSR).
    const versaoCatalogo = plataforma ? versionById.get(plataforma) : undefined;
    let comparativo: ReturnType<typeof compararSkill> | null = null;
    if (versaoNova && v && versaoCatalogo && v.matcher && versaoCatalogo.matcher) {
      const orgEntrada: ComparativoEntrada = {
        description: v.description,
        body: v.body ?? "",
        matcher: v.matcher,
      };
      const catalogoEntrada: ComparativoEntrada = {
        description: versaoCatalogo.description,
        body: versaoCatalogo.body ?? "",
        matcher: versaoCatalogo.matcher,
      };
      comparativo = compararSkill(orgEntrada, catalogoEntrada);
    }
    return {
      name: p.name,
      description: v?.description ?? "",
      version_id: p.version_id,
      source: (forked ? "catalog" : "manual") as "catalog" | "manual",
      versao_nova_catalogo: versaoNova,
      comparativo,
      updated_at: p.updated_at,
    };
  });

  const installedNames = new Set(installed.map((i) => i.name));
  const catalog: SkillsState["catalog"] = platformRows
    .filter((p) => !installedNames.has(p.name))
    .map((p) => ({ name: p.name, description: versionById.get(p.version_id)?.description ?? "" }));

  const initialState: SkillsState = { installed, catalog };
  const idioma = user.idioma;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      {/* O título da tela ("IA") é da casca; este nomeia a região para leitor de tela. */}
      <h2 className="sr-only">{traduzir("Skills da IA", idioma)}</h2>
      <SkillsClient initialState={initialState} />
    </div>
  );
}
