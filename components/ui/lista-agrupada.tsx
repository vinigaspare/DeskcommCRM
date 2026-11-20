/**
 * LISTA AGRUPADA (base E, DESIGN.md 9).
 *
 * A lista do iPhone: linhas dentro de um cartão, com um separador fino que
 * começa depois do avatar (ou do ícone) e seta à direita na linha que navega.
 *
 * `ListaAgrupada` é o cartão. `LinhaDaLista` é uma linha: vira link quando
 * recebe `href`, botão quando recebe `onClick`, e texto parado sem nenhum dos
 * dois. Cartão dentro de cartão não entra: a lista JÁ é o cartão, então ela não
 * vai dentro de outro `Card` (use `semCartao` para pôr as linhas num cartão que
 * já existe).
 *
 * Estados da linha: repouso, hover, pressionado, foco, selecionada, desligada.
 * Carregando e vazio são da lista: `carregando` desenha esqueletos no formato
 * das linhas, e `vazio` aparece quando não há linha nenhuma.
 */
import Link from "next/link";
import * as React from "react";

import { CaretRight } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export function ListaAgrupada({
  children,
  carregando = false,
  linhasNoEsqueleto = 3,
  vazio,
  semCartao = false,
  className,
  ...props
}: React.HTMLAttributes<HTMLUListElement> & {
  carregando?: boolean;
  linhasNoEsqueleto?: number;
  /** O que aparece quando a lista não tem linha: normalmente um `EmptyState`. */
  vazio?: React.ReactNode;
  /** As linhas entram num cartão que já existe: sem fundo, raio e sombra daqui. */
  semCartao?: boolean;
}) {
  const semLinhas = React.Children.count(children) === 0;
  const caixa = semCartao ? "" : "overflow-hidden rounded-xl bg-surface shadow-sm";
  if (carregando) {
    return (
      <ul aria-busy className={cn(caixa, className)} {...props}>
        {Array.from({ length: linhasNoEsqueleto }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3">
            <span className="ds-esqueleto size-10 shrink-0 rounded-full" />
            <span className="flex-1 space-y-2">
              <span className="ds-esqueleto block h-3 w-2/5 rounded-full" />
              <span className="ds-esqueleto block h-3 w-3/5 rounded-full" />
            </span>
          </li>
        ))}
      </ul>
    );
  }
  if (semLinhas && vazio) return <div className={cn(caixa, className)}>{vazio}</div>;
  return (
    <ul className={cn(caixa, className)} {...props}>
      {children}
    </ul>
  );
}

export function LinhaDaLista({
  inicio,
  titulo,
  descricao,
  fim,
  href,
  onClick,
  selecionada = false,
  desligada = false,
  className,
}: {
  /** Avatar, foto ou ícone. O separador começa depois dele. */
  inicio?: React.ReactNode;
  titulo: React.ReactNode;
  /** A prévia cinza embaixo do título. */
  descricao?: React.ReactNode;
  /** O que fica à direita: tempo, selo, valor. */
  fim?: React.ReactNode;
  href?: string;
  onClick?: () => void;
  selecionada?: boolean;
  desligada?: boolean;
  className?: string;
}) {
  const navega = !!href || !!onClick;
  const conteudo = (
    <>
      {inicio ? <span className="flex shrink-0 items-center">{inicio}</span> : null}
      {/* O separador mora nesta caixa, então começa depois do `inicio`. */}
      <span className="flex min-w-0 flex-1 items-center gap-3 border-b border-border py-2.5 pr-4 group-last/linha:border-b-0">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
            {titulo}
          </span>
          {descricao ? (
            <span className="block truncate text-[13px] leading-snug text-muted-foreground">
              {descricao}
            </span>
          ) : null}
        </span>
        {fim ? (
          <span className="flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground tabular-nums">
            {fim}
          </span>
        ) : null}
        {navega ? <CaretRight size={16} aria-hidden className="shrink-0 text-neutral-400" /> : null}
      </span>
    </>
  );
  const classe = cn(
    "flex min-h-12 w-full items-center gap-3 pl-4 text-left",
    navega &&
      "transition-colors duration-fast hover:bg-surface-elevated/60 active:bg-surface-elevated focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    selecionada && "bg-accent-50",
    desligada && "pointer-events-none opacity-50",
  );
  return (
    <li className={cn("group/linha", className)}>
      {href ? (
        <Link
          href={href}
          aria-current={selecionada ? "true" : undefined}
          aria-disabled={desligada || undefined}
          className={classe}
        >
          {conteudo}
        </Link>
      ) : onClick ? (
        <button
          type="button"
          onClick={onClick}
          disabled={desligada}
          aria-pressed={selecionada || undefined}
          className={classe}
        >
          {conteudo}
        </button>
      ) : (
        <div className={classe}>{conteudo}</div>
      )}
    </li>
  );
}
