/**
 * Configurações → E-mail (Nautilus).
 *
 * Conecta a caixa da empresa por IMAP e SMTP: os e-mails que chegam viram
 * conversa na Inbox e a resposta sai pela mesma caixa. Gerente para cima, a
 * mesma régua da rota.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

import { CanalDeEmailClient } from "./_client";

export const dynamic = "force-dynamic";

export default async function CanalDeEmailPage() {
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
        <h1 className="text-2xl font-semibold tracking-tight">{t("E-mail")}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t(
            "Conecte a caixa de e-mail da empresa. Os e-mails que chegarem a partir de agora viram conversa na Inbox, e a resposta sai pela mesma caixa, no mesmo fio, do endereço da empresa.",
          )}
        </p>
      </header>
      <CanalDeEmailClient />
    </div>
  );
}
