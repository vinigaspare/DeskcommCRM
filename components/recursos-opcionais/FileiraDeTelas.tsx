/**
 * A fileira de links entre telas irmãs dos Ajustes (base E, Etapa 9).
 *
 * Dois pares usam: "Recursos opcionais" e "Extensões"; "API" e "Assistente
 * externo". Cada rota continua existindo sozinha, a fileira só troca entre
 * elas. Quem chama decide quais irmãs a pessoa pode abrir e passa só essas:
 * com uma tela só, a fileira não aparece (um link sozinho não troca nada).
 *
 * Sem `"use client"` de propósito: página de servidor desenha a fileira, e por
 * isso as classes vêm de `segmentado-classes.ts`.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { cn } from "@/lib/utils";

export interface TelaIrma {
  href: string;
  /** Já traduzido. */
  rotulo: string;
  atual: boolean;
}

export function FileiraDeTelas({
  rotulo,
  telas,
  className,
}: {
  /** Nome acessível da fileira. Já traduzido. */
  rotulo: string;
  telas: readonly TelaIrma[];
  className?: string;
}) {
  if (telas.length < 2) return null;
  return (
    <nav
      aria-label={rotulo}
      data-fileira-de-telas=""
      className={cn(trilhoSegmentado, "self-start max-md:w-full", className)}
    >
      {telas.map((tela) => (
        <Link
          key={tela.href}
          href={tela.href}
          aria-current={tela.atual ? "page" : undefined}
          className={cn(opcaoSegmentada(tela.atual), "max-md:flex-1 max-md:justify-center")}
        >
          {tela.rotulo}
        </Link>
      ))}
    </nav>
  );
}
