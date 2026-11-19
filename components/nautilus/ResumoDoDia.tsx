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
 * No celular as ações saem do cartão e rolam para o lado, como no desenho.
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
  emFaixa = false,
  className,
}: {
  titulo: string;
  /** A frase do resumo. */
  children: ReactNode;
  acoes?: readonly AcaoDoResumo[];
  /**
   * O arranjo do Radar no desenho: no computador, uma faixa baixa com o título e
   * a frase à esquerda e as ações à direita, em vez de três andares.
   */
  emFaixa?: boolean;
  className?: string;
}) {
  // Base E. No computador é um cartão só: quadrado do brilho, título, frase e as
  // ações em pílulas cinza-claras, sem ícone. No celular o resumo é só o brilho
  // e a frase num cartão, sem título à vista (ele fica para o leitor de tela), e
  // as ações saem para baixo dele, numa fileira de pílulas brancas com ícone que
  // rola para o lado, como no desenho. Por isso a casca do cartão muda de
  // elemento conforme a largura, e a lista de ações é uma só.
  return (
    <section
      aria-label={titulo}
      data-resumo-do-dia=""
      className={cn(
        "min-w-0 sm:rounded-xl sm:bg-surface sm:px-5 sm:py-4 sm:shadow-sm",
        emFaixa && "lg:flex lg:items-center lg:gap-6",
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3 max-sm:rounded-xl max-sm:bg-surface max-sm:p-4 max-sm:shadow-sm sm:flex-1 sm:gap-4">
        <span
          aria-hidden
          className="grid shrink-0 place-items-center text-accent-500 max-sm:pt-0.5 sm:size-11 sm:rounded-lg sm:bg-accent-soft"
        >
          <Sparkle size={22} weight="fill" className="sm:hidden" />
          <Sparkle size={22} className="max-sm:hidden" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="ds-titulo-de-cartao text-foreground max-sm:sr-only">{titulo}</h2>
          <p
            className={cn(
              "text-[15px] leading-normal text-foreground sm:mt-0.5 lg:text-sm",
              emFaixa && "lg:text-[13px] lg:text-muted-foreground",
            )}
          >
            {children}
          </p>
        </div>
      </div>
      {acoes.length > 0 ? (
        <ul
          className={cn(
            "-mx-4 mt-3 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:mt-2.5 sm:flex-wrap sm:px-0 sm:py-0 sm:pl-[60px]",
            emFaixa && "lg:mt-0 lg:shrink-0 lg:flex-nowrap lg:pl-0",
          )}
        >
          {acoes.map((a) => {
            const Icone = a.icone;
            return (
              <li key={a.href + a.rotulo} className="shrink-0">
                <Link
                  href={a.href}
                  {...a.marcador}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm whitespace-nowrap lg:min-h-9",
                    "transition-[background-color,scale] duration-fast ease-out active:scale-[0.98]",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                    a.principal
                      ? "bg-accent font-medium text-accent-foreground shadow-xs hover:bg-accent-hover"
                      : "bg-surface text-foreground shadow-sm hover:bg-surface-elevated sm:bg-neutro-bg sm:shadow-none sm:hover:bg-neutral-200",
                  )}
                >
                  {Icone ? (
                    <Icone
                      size={16}
                      aria-hidden
                      className={cn("sm:hidden", a.principal ? undefined : "text-accent-500")}
                    />
                  ) : null}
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
