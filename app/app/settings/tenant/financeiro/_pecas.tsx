"use client";
/**
 * As peças que as cinco seções do Financeiro repetem (base E, Etapa 9): o cartão
 * da seção, a linha da lista e a classe dos seletores.
 *
 * Os seletores continuam sendo o `<select>` do navegador de propósito: a tela e
 * os testes leem as opções pelo nome (`option`), e trocar a peça mudaria o
 * comportamento do teclado e do celular. Aqui muda só o desenho.
 */
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** O seletor do navegador com o mesmo desenho do campo de texto da fundação. */
export const CLASSE_DO_SELETOR =
  "h-10 min-h-11 max-w-full rounded-md border border-border-strong bg-surface px-3 text-base text-text lg:min-h-0 md:text-[15px] " +
  "transition-[border-color,box-shadow] duration-fast ease-out hover:border-neutral-400 " +
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

/** A fileira de campos de criação e edição de uma seção. */
export const CLASSE_DOS_CAMPOS =
  "flex flex-col gap-2 rounded-lg bg-surface-elevated p-3 sm:flex-row sm:flex-wrap sm:items-end";

/** A lista de itens: linhas com separador fino, sem caixa em volta de cada uma. */
export const CLASSE_DA_LISTA = "flex flex-col";
export const CLASSE_DA_LINHA =
  "flex min-h-14 items-center justify-between gap-3 border-b border-border py-1 text-[15px] last:border-b-0";

/** O "x" de remover: 44 px de alvo no celular, 36 no computador. */
export const CLASSE_DO_BOTAO_DE_REMOVER =
  "grid size-11 shrink-0 place-items-center rounded-full text-text-muted transition-colors duration-fast hover:bg-surface-elevated hover:text-text " +
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:size-9";

export function CartaoDeSecao({
  id,
  titulo,
  descricao,
  nota,
  children,
}: {
  /** A âncora da seção: a régua do alto da tela leva até aqui. */
  id: string;
  /** Já traduzido por quem chama. */
  titulo: string;
  descricao: string;
  /** A segunda linha de explicação, menor. */
  nota?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <section id={id} className="scroll-mt-4 space-y-3 p-4 sm:p-5">
        <div className="space-y-1">
          <h2 className="ds-titulo-de-cartao">{titulo}</h2>
          <p className="text-[13px] leading-snug text-text-muted">{descricao}</p>
          {nota ? <p className="text-xs text-text-muted">{nota}</p> : null}
        </div>
        {children}
      </section>
    </Card>
  );
}

/** O que a seção mostra sem item nenhum: a frase que diz o que falta. */
export function SecaoVazia({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("rounded-lg bg-surface-elevated p-3 text-sm text-text-muted", className)}>
      {children}
    </p>
  );
}
