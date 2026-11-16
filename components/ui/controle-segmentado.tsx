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

import { opcaoSegmentada, trilhoSegmentado } from "./segmentado-classes";

// As classes moram em `segmentado-classes.ts`, sem `"use client"`, para página
// de servidor também poder desenhar o controle com links.
export { opcaoSegmentada, trilhoSegmentado };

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
