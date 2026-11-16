"use client";

/**
 * CONTROLE SEGMENTADO (base E, DESIGN.md 9).
 *
 * Trilho de vidro cinza em pílula (`ds-trilho`), opção ativa em branco sólido
 * com sombra curta. É o
 * controle "Hoje, Semana, Mês" do Início e as abas da área no cabeçalho da tela.
 *
 * Duas formas, o mesmo desenho:
 * - `ControleSegmentado`: opções que trocam um valor na própria tela (botões).
 * - `trilhoSegmentado` e `opcaoSegmentada`: só as classes, para quem precisa de
 *   outra tag por dentro. O cabeçalho da tela usa com `<Link>`, porque ali cada
 *   opção é uma página e o prefetch é por intenção.
 *
 * Estados: repouso, hover, pressionado (encolhe 2%), foco (anel no grau 500),
 * ativo, desligado e carregando (a opção ativa pulsa e o grupo fica `aria-busy`).
 * Vazio: sem opções o controle não desenha nada.
 */
import * as React from "react";

import { cn } from "@/lib/utils";

/** O trilho: pílula de vidro cinza que rola para o lado quando as opções não cabem. */
export const trilhoSegmentado =
  "ds-trilho inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 [scrollbar-width:none]";

/** Uma opção. `ativo` é a opção escolhida (ou a página aberta). */
export function opcaoSegmentada(ativo: boolean): string {
  return cn(
    "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm lg:min-h-9",
    "transition-[background-color,color,box-shadow,scale] duration-fast ease-out active:scale-[0.98]",
    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    ativo
      ? "bg-surface font-semibold text-foreground shadow-xs"
      : "font-medium text-muted-foreground hover:text-foreground",
  );
}

/** O contador ao lado do rótulo: pílula no destaque, algarismo tabular. */
export function ContadorSegmentado({ children, rotulo }: { children: React.ReactNode; rotulo?: string }) {
  return (
    <span
      aria-label={rotulo}
      title={rotulo}
      className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-semibold leading-none tabular-nums text-accent-foreground"
    >
      {children}
    </span>
  );
}

export interface OpcaoDoControle<T extends string> {
  id: T;
  rotulo: React.ReactNode;
  contador?: React.ReactNode;
  desligada?: boolean;
}

export function ControleSegmentado<T extends string>({
  rotulo,
  opcoes,
  valor,
  onMudar,
  carregando = false,
  className,
}: {
  /** Nome do grupo para leitor de tela, por exemplo "Período". */
  rotulo: string;
  opcoes: readonly OpcaoDoControle<T>[];
  valor: T;
  onMudar: (valor: T) => void;
  carregando?: boolean;
  className?: string;
}) {
  if (opcoes.length === 0) return null;
  return (
    <div role="group" aria-label={rotulo} aria-busy={carregando || undefined} className={cn(trilhoSegmentado, className)}>
      {opcoes.map((o) => {
        const ativo = o.id === valor;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={ativo}
            disabled={o.desligada}
            onClick={() => onMudar(o.id)}
            className={cn(opcaoSegmentada(ativo), ativo && carregando && "animate-pulse")}
          >
            {o.rotulo}
            {o.contador != null ? <ContadorSegmentado>{o.contador}</ContadorSegmentado> : null}
          </button>
        );
      })}
    </div>
  );
}
