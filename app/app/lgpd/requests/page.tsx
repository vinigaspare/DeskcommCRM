import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { RequestsTable } from "./RequestsTable";

export const dynamic = "force-dynamic";

export default async function LgpdRequestsPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);

  if (!activeOrg) redirect("/app");

  // Permission: role >= admin OR platform_admin (lgpd:execute)
  const isAllowed =
    (user.is_platform_admin && !user.support) || ROLE_RANK[activeOrg.role] >= ROLE_RANK.admin;
  if (!isAllowed) redirect("/app");

  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      {/* O título visível é da casca (a aba da tela); o nome e a explicação ficam para leitor de tela. */}
      <h2 className="sr-only">{t("Solicitações LGPD")}</h2>
      <p className="sr-only">{t("Anonimizações e solicitações de dados de titulares. Apenas admins.")}</p>
      <RequestsTable />
    </div>
  );
}
