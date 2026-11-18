import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { CaseList } from "./_components/CaseList";
import { FileiraDeCasos } from "./_components/FileiraDeCasos";

export const dynamic = "force-dynamic";

export default async function CasesPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  // GET/POST de /api/v1/ai/cases exigem role agent+ (requireRole("agent")) —
  // abaixo disso a rota nem devolve dado, então a tela inteira gate aqui.
  if (!activeOrg || ROLE_RANK[activeOrg.role] < ROLE_RANK.agent) redirect("/app");
  const idioma = user.idioma;

  // O MESMO gate da página do Aviso no WhatsApp: o atalho do cabeçalho só
  // aparece para quem ela deixa entrar.
  const podeConfigurarAviso =
    (user.is_platform_admin && !user.support) || ROLE_RANK[activeOrg.role] >= ROLE_RANK.admin;

  return (
    <div className="flex h-[calc(100dvh-var(--faixas-de-cima,0px)-3.5rem-var(--abas-do-grupo,0px)-var(--space-6)-max(var(--space-6),var(--rodape-ocupado,0px)))] min-h-0 flex-col">
      {/* O título "IA" é da casca; aqui fica só o nome da região para leitor de tela. */}
      <h2 className="sr-only">{traduzir("Casos", idioma)}</h2>
      <CaseList
        podeConfigurarAviso={podeConfigurarAviso}
        heading={<FileiraDeCasos atual="casos" podeVerCasos />}
      />
    </div>
  );
}
