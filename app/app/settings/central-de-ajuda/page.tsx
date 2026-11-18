/**
 * Configurações → Central de ajuda (Nautilus).
 *
 * Os artigos da empresa: publicado aparece na página pública `/ajuda/<slug>` e
 * entra na base de conhecimento da IA pela fonte "Central de ajuda". Gerente
 * para cima, a mesma régua das rotas de escrita.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

import { CentralDeAjudaClient } from "./_client";

export const dynamic = "force-dynamic";

export default async function CentralDeAjudaPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }
  const { data } = await createAdminClient()
    .from("organizations")
    .select("slug")
    .eq("id", activeOrg.orgId)
    .maybeSingle();
  const slug = (data as { slug: string | null } | null)?.slug ?? null;
  const t = (texto: string) => traduzir(texto, user.idioma);

  return (
    <>
      {/* O nome da tela já está na aba da casca; este título é só para leitor de tela. */}
      <h2 className="sr-only">{t("Central de ajuda")}</h2>
      <CentralDeAjudaClient enderecoPublico={slug ? `/ajuda/${slug}` : null} />
    </>
  );
}
