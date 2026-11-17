import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { ROLE_RANK } from "@/lib/auth/types";

import { FileiraDeAtividades } from "../activities/_fileira";
import { AuditClient } from "./_client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Histórico de ações" };

/**
 * Base E: o Histórico mora dentro de Atividades (aba "Mais" de Resultados). O
 * título "Resultados" é da casca; aqui fica o nome da tela para leitor de tela
 * e a fileira que volta para Atividades.
 */
export default async function AuditPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }
  const t = (texto: string) => traduzir(texto, user.idioma);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <h2 className="sr-only">{t("Histórico de ações")}</h2>
      {/* Quem chegou aqui já passou pela regra acima, e Atividades abre para
          qualquer papel: os dois links aparecem. */}
      <FileiraDeAtividades atual="historico" t={t} podeVerHistorico />
      <AuditClient />
    </div>
  );
}
