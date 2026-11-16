import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { ConexoesShell } from "@/components/connections/ConexoesShell";
import { canalGraphParceiroLigado, GRAPH_PARTNER_LABEL } from "@/lib/channels/graph-parceiro/credentials";
import { traduzir } from "@/lib/i18n/dicionario";
import { isConfigured } from "@/lib/nuvemshop/config";
import { estadoDaLoja, loadIntegration } from "@/app/app/integrations/nuvemshop/_components/integracao";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Conexões" };

export default async function ConnectionsPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) {
    redirect("/403");
  }
  const idioma = user.idioma;

  const key = process.env.WAHA_API_KEY;
  const wahaConfigured = Boolean(
    process.env.WAHA_API_BASE_URL && key && key !== "dev_plaintext_change_me",
  );
  const wacallsConfigured = Boolean(process.env.WACALLS_API_BASE_URL);

  // A loja entra na lista de canais, no grupo E-commerce, só na instalação que
  // tem a integração configurada: sem as credenciais não há o que conectar, e a
  // linha seria uma porta para um aviso de instalação.
  const loja = isConfigured() ? { estado: estadoDaLoja(await loadIntegration(activeOrg.orgId)) } : null;

  // Base E: o título "Conversas", as abas da área e o botão "Conectar canal"
  // vêm do cabeçalho da casca. Aqui fica só o nome da região, para leitor de tela.
  return (
    <div className="mx-auto flex h-full w-full max-w-[1400px] flex-col gap-4">
      <h2 className="sr-only">{traduzir("Conexões", idioma)}</h2>
      <ConexoesShell
        wahaConfigured={wahaConfigured}
        wacallsConfigured={wacallsConfigured}
        graphParceiro={canalGraphParceiroLigado() ? { label: GRAPH_PARTNER_LABEL } : null}
        loja={loja}
      />
    </div>
  );
}
