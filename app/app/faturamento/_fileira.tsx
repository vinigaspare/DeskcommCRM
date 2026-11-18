/**
 * A fileira do Faturamento (base E): Faturamento e Honorários são duas rotas
 * que moram na mesma aba da casca. Honorários não tem aba própria, então é esta
 * fileira de links que leva de uma tela para a outra.
 *
 * Sem `"use client"` e sem hook de propósito: as duas páginas que a desenham
 * são de servidor e passam o `t` delas (`traduzir` com o idioma de quem lê).
 *
 * Papel e módulo: as duas páginas abrem para `viewer`. A diferença é o módulo.
 * Faturamento é núcleo. Honorários só existe onde o módulo `honorarios` está
 * instalado (ADR-0002), e por isso o link dele depende de `comHonorarios`, que
 * a página lê com `moduloLigado`. Sem o módulo sobra uma tela só, e fileira de
 * um link é ruído: não desenha nada.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { cn } from "@/lib/utils";

export type TelaDoFaturamento = "faturamento" | "honorarios";

export function FileiraDoFaturamento({
  atual,
  t,
  comHonorarios,
  className,
}: {
  atual: TelaDoFaturamento;
  t: (texto: string) => string;
  /** O módulo de honorários está instalado: só então o link dele aparece. */
  comHonorarios: boolean;
  className?: string;
}) {
  const telas: readonly { id: TelaDoFaturamento; href: string; rotulo: string }[] = [
    { id: "faturamento", href: "/app/faturamento", rotulo: t("Faturamento") },
    ...(comHonorarios
      ? [{ id: "honorarios" as const, href: "/app/honorarios", rotulo: t("Honorários") }]
      : []),
  ];
  if (telas.length < 2) return null;
  return (
    <nav
      aria-label={t("Telas de Faturamento")}
      data-testid="fileira-do-faturamento"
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
