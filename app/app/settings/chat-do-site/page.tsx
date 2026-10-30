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
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Chat do site")}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t(
            "Uma janela de conversa no site da empresa. O visitante deixa nome e WhatsApp, escreve, e a conversa chega na Inbox como as do WhatsApp, para a equipe ou o agente responder.",
          )}
        </p>
      </header>
      <ChatDoSiteClient />
    </div>
  );
}
