/**
 * NAUTILUS, base E: O CARTÃO DE RESUMO, no topo do Início e do Radar.
 *
 * Um quadrado com o brilho no destaque suave, o título, a frase que diz por
 * onde começar e as ações de um toque, em pílula. Cada ação leva ao lugar onde
 * a pendência se resolve, com o número dela no rótulo.
 *
 * A frase vem pronta de quem usa. Este componente só desenha: não sabe se o
 * texto foi escrito por regra ou pelo modelo, e por isso o título também vem de
 * fora (ver `lib/nautilus/resumo-do-inicio.ts`).
 *
 * No celular as ações rolam para o lado, como no desenho.
 */
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";

import { Sparkle } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface AcaoDoResumo {
  rotulo: string;
  href: string;
  icone?: ComponentType<{ size?: number; "aria-hidden"?: boolean; className?: string }>;
  /** A ação principal do cartão: uma só, em preenchimento de destaque. */
  principal?: boolean;
  /** Atributos de dado para teste e para medição (`data-atalho-painel`). */
  marcador?: Record<string, string>;
}

export function ResumoDoDia({
  titulo,
  children,
  acoes = [],
  className,
}: {
  titulo: string;
  /** A frase do resumo. */
  children: ReactNode;
  acoes?: readonly AcaoDoResumo[];
  className?: string;
}) {
  return (
    <section aria-label={titulo} data-resumo-do-dia="" className={cn("min-w-0 rounded-xl bg-surface p-4 shadow-sm sm:p-5", className)}>
      <div className="flex items-start gap-3 sm:gap-4">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-500">
          <Sparkle size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="ds-titulo-de-cartao text-foreground">{titulo}</h2>
          <p className="mt-0.5 text-[15px] leading-normal text-foreground">{children}</p>
        </div>
      </div>
      {acoes.length > 0 ? (
        <ul className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 sm:pl-[60px]">
          {acoes.map((a) => {
            const Icone = a.icone;
            return (
              <li key={a.href + a.rotulo} className="shrink-0">
                <Link
                  href={a.href}
                  {...a.marcador}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-medium lg:min-h-9",
                    "transition-[background-color,scale] duration-fast ease-out active:scale-[0.98]",
                    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                    a.principal
                      ? "bg-accent text-accent-foreground shadow-xs hover:bg-accent-hover"
                      : "bg-surface-elevated text-foreground hover:bg-neutral-200",
                  )}
                >
                  {Icone ? <Icone size={16} aria-hidden className={a.principal ? undefined : "text-accent-500"} /> : null}
                  {a.rotulo}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
