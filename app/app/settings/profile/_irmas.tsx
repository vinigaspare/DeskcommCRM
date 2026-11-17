/**
 * A fileira de telas irmãs dos ajustes da conta (base E): Perfil com Segurança,
 * Notificações com App no celular. Cada rota continua existindo e sendo destino
 * do catálogo; aqui só mora o desenho que o par repete no alto da tela.
 *
 * Sem `"use client"` de propósito: as quatro páginas são de servidor e já
 * entregam o rótulo traduzido. As quatro rotas são portas essenciais
 * (`PORTAS_ESSENCIAIS`, em `lib/navigation/interface.ts`): toda pessoa abre as
 * quatro, então não há irmã para esconder.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { cn } from "@/lib/utils";

export interface TelaIrma {
  href: string;
  /** Já traduzido. */
  rotulo: string;
  /** Só onde uma spec já procurava o link por este nome. */
  testId?: string;
}

export function FileiraDeIrmas({
  rotulo,
  telas,
  atual,
}: {
  /** Nome da navegação para leitor de tela. Já traduzido. */
  rotulo: string;
  telas: readonly TelaIrma[];
  /** O `href` da tela aberta. */
  atual: string;
}) {
  return (
    <nav aria-label={rotulo} className={cn(trilhoSegmentado, "self-start max-md:self-stretch")}>
      {telas.map((tela) => (
        <Link
          key={tela.href}
          href={tela.href}
          aria-current={tela.href === atual ? "page" : undefined}
          data-testid={tela.testId}
          className={cn(
            opcaoSegmentada(tela.href === atual),
            "max-md:flex-1 max-md:justify-center",
          )}
        >
          {tela.rotulo}
        </Link>
      ))}
    </nav>
  );
}
