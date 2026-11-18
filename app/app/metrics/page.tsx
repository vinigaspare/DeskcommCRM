import type { Metadata } from "next";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { ROLE_RANK } from "@/lib/auth/types";

import { MetricsClient } from "./_components/MetricsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Desempenho" };

export default async function MetricsPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  // spec 13 §6.1: agent vê as próprias (RLS); a comparação por atendente é manager+.
  const canCompare = !!activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;
  // `t` local em vez do hook: esta página é componente de SERVIDOR, e lá o
  // idioma vem resolvido em `user.idioma` (a cadeia pessoa → organização →
  // padrão vive em `lib/auth/server.ts`), sem reler o `locale` cru.
  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);

  // Base E: o `<h1>` ("Resultados") e as abas são da casca, e o respiro em
  // volta também. Aqui fica só o nome da região para leitor de tela, com a
  // janela dos números (30 dias, fixa nas rotas).
  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">
        {canCompare
          ? t("Atrito, funil e performance por atendente nos últimos 30 dias.")
          : t("Atrito, seu funil e sua performance nos últimos 30 dias.")}
      </h2>
      <MetricsClient canCompare={canCompare} currentUserId={user.id} />
    </div>
  );
}
