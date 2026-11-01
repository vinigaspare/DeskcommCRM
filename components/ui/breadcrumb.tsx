/**
 * Trilha de navegação (passo 1.4 do pós-virada).
 *
 * `<nav>` com nome, lista ordenada e a última parte marcada como a página
 * atual (`aria-current="page"`), sem link: link para a própria página é
 * controle que não leva a lugar nenhum. Os separadores ficam fora da leitura.
 */
import Link from "next/link";
import * as React from "react";

import { CaretRight } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface ParteDaTrilha {
  rotulo: string;
  /** Sem `href`, a parte é só texto. A última nunca vira link. */
  href?: string;
}

export function Breadcrumb({
  partes,
  rotulo,
  className,
}: {
  partes: ParteDaTrilha[];
  /** O nome da trilha para o leitor de tela, já traduzido ("Você está em"). */
  rotulo: string;
  className?: string;
}) {
  return (
    <nav aria-label={rotulo} className={className}>
      <ol className="flex flex-wrap items-center gap-1 text-sm text-text-muted">
        {partes.map((parte, i) => {
          const ultima = i === partes.length - 1;
          return (
            <li key={`${i}-${parte.rotulo}`} className="flex min-w-0 items-center gap-1">
              {ultima ? (
                <span aria-current="page" className="truncate font-medium text-text">
                  {parte.rotulo}
                </span>
              ) : parte.href ? (
                <Link
                  href={parte.href}
                  className="truncate rounded-sm underline-offset-2 hover:text-text hover:underline focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden"
                >
                  {parte.rotulo}
                </Link>
              ) : (
                <span className="truncate">{parte.rotulo}</span>
              )}
              {ultima ? null : <CaretRight aria-hidden className={cn("size-3 shrink-0 text-text-subtle")} />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
