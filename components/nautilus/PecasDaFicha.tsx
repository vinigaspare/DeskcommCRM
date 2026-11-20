"use client";

/**
 * NAUTILUS, base E: as peças pequenas do topo e das seções da ficha do contato.
 *
 * Moram fora de `FichaUnica.tsx` de propósito: os testes da ficha trocam aquele
 * módulo inteiro por um dublê que só devolve `CorpoDaFicha`, e uma peça
 * importada de lá pelo topo da ficha chegaria `undefined`.
 */
import Link from "next/link";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * O título de cada seção da ficha. No computador é o título de cartão (24px,
 * negrito, o mesmo `--tipo-titulo-de-cartao` de `ds-titulo-de-cartao`); no
 * celular vira o selo cinza do desenho aprovado. Escrito em utilitários e não
 * com `ds-titulo-de-cartao` porque aquela classe vence qualquer utilitário de
 * tamanho, e o celular precisa de outro.
 */
export const TITULO_DE_SECAO_DA_FICHA = cn(
  "inline-flex w-fit items-center rounded-full bg-neutro-bg px-3 py-1 text-[15px] font-medium leading-snug text-neutro-fg lg:text-sm",
  "md:block md:w-auto md:rounded-none md:bg-transparent md:p-0 md:text-[length:var(--tipo-titulo-de-cartao)] md:font-bold md:leading-[1.2] md:tracking-[-0.015em] md:text-foreground",
);

const RAIZ = cn(
  "group flex min-w-[4.5rem] flex-col items-center gap-1.5 rounded-2xl px-1 text-[13px] font-medium text-foreground md:text-[15px]",
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
  "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
);

const CIRCULO = cn(
  "grid size-12 place-items-center rounded-full bg-surface shadow-sm",
  "transition-[background-color,scale] duration-fast ease-out group-hover:bg-surface-elevated group-active:scale-[0.96]",
  "[&_svg]:size-[22px]",
);

/**
 * No computador o "Editar" é pílula branca com sombra, depois da divisória; no
 * celular é mais um botão redondo da fileira. Um elemento só nos dois tamanhos:
 * duas cópias dariam dois botões "Editar" para quem procura pelo nome.
 */
const RAIZ_PILULA =
  "md:h-10 md:min-w-0 md:flex-row md:gap-2 md:rounded-full md:bg-surface md:px-4 md:shadow-sm md:hover:bg-surface-elevated";
const CIRCULO_PILULA =
  "md:size-auto md:bg-transparent md:shadow-none md:group-hover:bg-transparent md:[&_svg]:size-4";

type Comum = {
  /** O ícone, já com a cor dele. */
  icone: ReactNode;
  /** O texto curto embaixo do círculo. */
  rotulo: string;
  /** No computador vira pílula com o ícone ao lado (o "Editar" do desenho). */
  pilulaNoComputador?: boolean;
};

type ComoBotao = Comum &
  Omit<ComponentPropsWithoutRef<"button">, "children"> & { href?: undefined };
type ComoLink = Comum &
  Omit<ComponentPropsWithoutRef<typeof Link>, "children" | "href"> & { href: string };

/** Ação do topo da ficha: círculo branco com o ícone e o rótulo embaixo. */
export function AcaoRedonda(props: ComoBotao | ComoLink) {
  const { icone, rotulo, pilulaNoComputador = false, className, ...resto } = props;
  const conteudo = (
    <>
      <span aria-hidden className={cn(CIRCULO, pilulaNoComputador && CIRCULO_PILULA)}>
        {icone}
      </span>
      <span className="leading-tight whitespace-nowrap">{rotulo}</span>
    </>
  );
  const classe = cn(RAIZ, pilulaNoComputador && RAIZ_PILULA, className);
  if (typeof resto.href === "string") {
    const { href, ...doLink } = resto as Omit<ComoLink, keyof Comum | "className">;
    return (
      <Link href={href} prefetch={false} className={classe} {...doLink}>
        {conteudo}
      </Link>
    );
  }
  const doBotao = resto as Omit<ComoBotao, keyof Comum | "className">;
  return (
    <button type="button" className={classe} {...doBotao}>
      {conteudo}
    </button>
  );
}
