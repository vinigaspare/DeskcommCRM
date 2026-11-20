import type { Metadata } from "next";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

import { Relatorios } from "./_components/Relatorios";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Atividades" };

/**
 * As duas abas são endereçáveis, como em `/app/team`: quem mandar o link da
 * aba Por etiqueta (`?aba=etiquetas`) abre nela. Valor desconhecido cai na aba
 * de sempre em vez de deixar as duas fechadas.
 *
 * `aba` em português porque é o que aparece na barra de endereço de quem usa
 * o produto — a mesma convenção do time e das telas de settings.
 *
 * Base E: o título "Resultados" e as abas são da casca. Aqui fica o nome da
 * tela para leitor de tela; o link que leva ao Histórico, que mora dentro de
 * Atividades, fica no trilho das abas (`Relatorios`).
 */
const ABAS: Record<string, string> = { atividades: "atividades", etiquetas: "etiquetas" };

export default async function ActivitiesReportPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string }>;
}) {
  const user = await requireAuth();
  // `t` local e não o hook: componente de SERVIDOR — o idioma já vem resolvido
  // pela cadeia pessoa → organização → padrão em `lib/auth/server.ts`.
  const t = (texto: string) => traduzir(texto, user.idioma);
  const { aba } = await searchParams;
  const abaInicial = ABAS[aba ?? ""] ?? "atividades";

  // A MESMA regra do `redirect` de `/app/audit`: o link só aparece para quem a
  // página de lá deixa entrar. Esta tela continua aberta a qualquer papel.
  const activeOrg = await resolveActiveOrg(user);
  const podeVerHistorico =
    !!activeOrg &&
    ((user.is_platform_admin && !user.support) || ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <h2 className="sr-only">{t("Atividades")}</h2>
      {/* As abas e o link do Histórico num trilho só, dentro de `Relatorios`. */}
      <Relatorios abaInicial={abaInicial} podeVerHistorico={podeVerHistorico} />
    </div>
  );
}
