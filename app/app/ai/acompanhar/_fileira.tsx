/**
 * A fileira de links no alto de Acompanhar (base E, Etapa 6).
 *
 * Execuções e os resultados do roteamento não têm aba própria no cabeçalho da
 * IA: moram dentro de Acompanhar. Esta fileira é a porta entre as três telas,
 * com a atual marcada por `aria-current="page"`.
 *
 * As três pedem o mesmo papel (gerente para cima; ver `page.tsx` de cada uma),
 * então quem vê uma vê as outras e a fileira não esconde nenhum link.
 *
 * Sem `"use client"` de propósito: a página de Acompanhar é de servidor e as
 * telas de Execuções são de cliente. Quem chama entrega o `t` que já tem.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { cn } from "@/lib/utils";

export type TelaDoAcompanhar = "acompanhar" | "execucoes" | "roteamento";

const TELAS: readonly { id: TelaDoAcompanhar; href: string }[] = [
  { id: "acompanhar", href: "/app/ai/acompanhar" },
  { id: "execucoes", href: "/app/ai/runs" },
  { id: "roteamento", href: "/app/ai/runs?tab=roteamento" },
];
// "Resumo", e não "Acompanhar": a aba do cabeçalho logo acima já se chama
// Acompanhar, e duas pílulas azuis com o mesmo nome empilhadas confundiam.
const ROTULO_DA_TELA = {
  acompanhar: "Resumo",
  execucoes: "Execuções",
  roteamento: "Roteamento",
} as const;

export function FileiraDoAcompanhar({
  atual,
  t,
  className,
}: {
  atual: TelaDoAcompanhar;
  t: (texto: string) => string;
  className?: string;
}) {
  return (
    <nav
      aria-label={t("Telas de acompanhar a IA")}
      className={cn(trilhoSegmentado, "shrink-0", className)}
    >
      {TELAS.map((tela) => (
        <Link
          key={tela.id}
          href={tela.href}
          aria-current={tela.id === atual ? "page" : undefined}
          className={cn(opcaoSegmentada(tela.id === atual), "max-md:flex-1 max-md:justify-center")}
        >
          {t(ROTULO_DA_TELA[tela.id])}
        </Link>
      ))}
    </nav>
  );
}
