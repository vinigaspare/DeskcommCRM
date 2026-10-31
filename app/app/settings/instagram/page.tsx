/**
 * Configurações → Instagram (Nautilus).
 *
 * Conecta a conta profissional pelo login do Instagram: o Direct vira conversa
 * na Inbox e a resposta sai pela Inbox, dentro das 24 h desde a última
 * mensagem da pessoa. Gerente para cima, a mesma régua da rota.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

import { CanalDoInstagramClient } from "./_client";

export const dynamic = "force-dynamic";

export default async function CanalDoInstagramPage() {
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
        <h1 className="text-2xl font-semibold tracking-tight">{t("Instagram")}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t(
            "Conecte a conta profissional do Instagram da empresa. As mensagens do Direct viram conversa na Inbox, e a resposta sai pela Inbox enquanto a janela de 24 horas da pessoa estiver aberta.",
          )}
        </p>
      </header>
      <CanalDoInstagramClient />
    </div>
  );
}
