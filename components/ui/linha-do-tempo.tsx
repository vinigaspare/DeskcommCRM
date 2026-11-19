/**
 * LINHA DO TEMPO (base E, DESIGN.md 9).
 *
 * Ponto no grau 500, horário em corpo forte e a linha em pílula
 * (`--color-surface-elevated`). É a "Agenda de hoje" do Início e a história de
 * um contato, de um pedido, de um follow-up.
 *
 * O horário usa algarismo tabular e largura fixa, para os pontos e os textos
 * ficarem alinhados de uma linha para a outra.
 *
 * Estados do item: repouso, hover e foco (quando navega), `feito` (ponto e
 * texto apagados) e `atual` (ponto com anel). Carregando e vazio são da lista.
 */
import Link from "next/link";
import * as React from "react";

import { cn } from "@/lib/utils";

export function LinhaDoTempo({
  children,
  carregando = false,
  vazio,
  className,
  ...props
}: React.HTMLAttributes<HTMLOListElement> & {
  carregando?: boolean;
  vazio?: React.ReactNode;
}) {
  if (carregando) {
    return (
      <ol aria-busy className={cn("space-y-2", className)} {...props}>
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="ds-esqueleto size-2.5 shrink-0 rounded-full" />
            <span className="ds-esqueleto h-9 flex-1 rounded-full" />
          </li>
        ))}
      </ol>
    );
  }
  if (React.Children.count(children) === 0 && vazio)
    return <div className={className}>{vazio}</div>;
  return (
    // O fio que liga os pontos é o `before` da lista, atrás dos pontos.
    <ol
      className={cn(
        "relative space-y-2 before:absolute before:top-4 before:bottom-4 before:left-[4px] before:w-0.5 before:rounded-full before:bg-border",
        className,
      )}
      {...props}
    >
      {children}
    </ol>
  );
}

export function ItemDaLinhaDoTempo({
  hora,
  children,
  href,
  feito = false,
  atual = false,
  className,
}: {
  /** "9h", "10h30". */
  hora: string;
  /** O texto da linha: "Marcos Vieira · Avaliação". */
  children: React.ReactNode;
  href?: string;
  feito?: boolean;
  atual?: boolean;
  className?: string;
}) {
  const pilula = cn(
    "flex min-h-8 min-w-0 flex-1 items-center gap-3 rounded-full bg-neutral-50 px-3.5 text-[15px] leading-snug lg:text-sm",
    feito ? "text-muted-foreground" : "text-foreground",
    href &&
      "transition-colors duration-fast hover:bg-neutral-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-11",
  );
  const dentro = (
    <>
      <span className="w-12 shrink-0 font-semibold tabular-nums">{hora}</span>
      <span aria-hidden className="h-4 w-px shrink-0 bg-border-strong" />
      <span className="min-w-0 truncate">{children}</span>
    </>
  );
  return (
    <li
      className={cn("relative flex items-center gap-3", className)}
      aria-current={atual ? "step" : undefined}
    >
      <span
        aria-hidden
        className={cn(
          "relative z-[1] size-2.5 shrink-0 rounded-full",
          feito ? "bg-neutral-400" : "bg-accent-500",
          atual && "ring-4 ring-accent-100",
        )}
      />
      {href ? (
        <Link href={href} className={pilula}>
          {dentro}
        </Link>
      ) : (
        <div className={pilula}>{dentro}</div>
      )}
    </li>
  );
}
