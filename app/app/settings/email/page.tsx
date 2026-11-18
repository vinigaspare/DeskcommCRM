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
    <>
      {/* O nome da tela já está na aba da casca; este título é só para leitor de tela. */}
      <h2 className="sr-only">{t("E-mail")}</h2>
      <CanalDeEmailClient />
    </>
  );
}
