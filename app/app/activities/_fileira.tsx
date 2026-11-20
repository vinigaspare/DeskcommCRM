/**
 * A fileira de Atividades (base E): Atividades e Histórico são duas rotas que
 * moram na mesma aba da casca ("Mais › Atividades"). O Histórico (`/app/audit`)
 * não tem aba própria, então é esta fileira de links que leva de uma para a
 * outra.
 *
 * Hoje só o Histórico a desenha: em Atividades o link do Histórico entrou no
 * trilho das abas (`_components/Relatorios.tsx`), para a tela não empilhar dois
 * trilhos. Sem `"use client"` e sem hook de propósito: a página é de servidor e
 * passa o `t` dela (`traduzir` com o idioma de quem lê).
 *
 * Papel: Atividades abre para qualquer pessoa da organização; o Histórico só
 * para gerente ou administrador (ou administrador da plataforma fora do
 * suporte). Por isso o link do Histórico depende de `podeVerHistorico`, que
 * cada página calcula com a MESMA regra do `redirect` de `/app/audit`. Quem
 * está no Histórico já pode abrir Atividades. Se uma das páginas mudar de
 * regra, a fileira muda junto.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { cn } from "@/lib/utils";

export type TelaDeAtividades = "atividades" | "historico";

export function FileiraDeAtividades({
  atual,
  t,
  podeVerHistorico,
  className,
}: {
  atual: TelaDeAtividades;
  t: (texto: string) => string;
  podeVerHistorico: boolean;
  className?: string;
}) {
  const telas: readonly { id: TelaDeAtividades; href: string; rotulo: string }[] = [
    { id: "atividades", href: "/app/activities", rotulo: t("Atividades") },
    ...(podeVerHistorico
      ? [{ id: "historico" as const, href: "/app/audit", rotulo: t("Histórico") }]
      : []),
  ];
  // Com uma tela só não há para onde ir: a fileira some em vez de virar enfeite.
  if (telas.length < 2) return null;
  return (
    <nav
      aria-label={t("Telas de Atividades")}
      data-testid="fileira-de-atividades"
      className={cn(
        trilhoSegmentado,
        "shrink-0 self-start max-md:flex max-md:self-stretch",
        className,
      )}
    >
      {telas.map((tela) => (
        <Link
          key={tela.id}
          href={tela.href}
          aria-current={tela.id === atual ? "page" : undefined}
          className={cn(opcaoSegmentada(tela.id === atual), "max-md:flex-1 max-md:justify-center")}
        >
          {tela.rotulo}
        </Link>
      ))}
    </nav>
  );
}
