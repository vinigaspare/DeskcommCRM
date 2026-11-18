/**
 * Configurações → Chat do site (Nautilus).
 *
 * Cria o canal, troca a aparência, mostra o código para colar no site e abre a
 * IA do canal (que nasce fechada, como todo canal). Gerente para cima, a mesma
 * régua das rotas.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

import { ChatDoSiteClient } from "./_client";

export const dynamic = "force-dynamic";

export default async function ChatDoSitePage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }
  const t = (texto: string) => traduzir(texto, user.idioma);
  return (
    <>
      {/* O nome da tela já está na aba da casca; este título é só para leitor de tela. */}
      <h2 className="sr-only">{t("Chat do site")}</h2>
      <ChatDoSiteClient />
    </>
  );
}
