import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ExtensionsManager } from "@/components/extensions/ExtensionsManager";
import { FileiraDeTelas } from "@/components/recursos-opcionais/FileiraDeTelas";
import { exigirProvaDeMfa, mfaEmDividaEstrita, requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Extensões" };

export default async function ExtensionsPage() {
  const user = await requireAuth();
  // As ações da instalação aqui exigem o código provado nesta sessão
  // (`regraPlatformAdmin`); quem as tem vai ao código antes, como no `/admin`.
  if (user.is_platform_admin && !user.support) await exigirProvaDeMfa(mfaEmDividaEstrita);
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");

  const idioma = user.idioma;
  // A mesma régua de `/app/settings/recursos`: gerente para cima, ou o dono do
  // servidor fora de sessão de suporte. Quem não abre a irmã não vê o link.
  const abreRecursos =
    (user.is_platform_admin && !user.support) || ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;

  return (
    <ExtensionsManager
      key={activeOrg.orgId}
      organizationId={activeOrg.orgId}
      actorId={user.id}
      supportMode={Boolean(user.support)}
      topo={
        <FileiraDeTelas
          rotulo={traduzir("Recursos e extensões", idioma)}
          telas={[
            ...(abreRecursos
              ? [{ href: "/app/settings/recursos", rotulo: traduzir("Recursos opcionais", idioma), atual: false }]
              : []),
            { href: "/app/extensions", rotulo: traduzir("Extensões", idioma), atual: true },
          ]}
        />
      }
    />
  );
}
