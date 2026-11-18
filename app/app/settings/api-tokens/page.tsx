import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { FileiraDeTelas } from "@/components/recursos-opcionais/FileiraDeTelas";
import { ApiTokensClient } from "./_components/ApiTokensClient";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";

export default async function ApiTokensPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg || ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) {
    redirect("/403");
  }
  const idioma = user.idioma;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      {/* O nome da tela já está na aba da casca; o título fica para leitor de tela e para as specs. */}
      <h2 className="sr-only">API Tokens</h2>
      <FileiraDeTelas
        rotulo={traduzir("API e assistente externo", idioma)}
        telas={[
          { href: "/app/settings/api-tokens", rotulo: traduzir("API", idioma), atual: true },
          // O Assistente externo abre para qualquer pessoa da empresa: a irmã sempre aparece.
          { href: "/app/settings/assistente-externo", rotulo: traduzir("Assistente externo", idioma), atual: false },
        ]}
      />
      <ApiTokensClient />
    </div>
  );
}
