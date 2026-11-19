/**
 * O `<select>` DO NAVEGADOR COM A CARA DO CAMPO DA BASE E (revisão visual de 18/11/2026).
 *
 * Nas telas de ajuste o seletor nativo aparecia com a seta do sistema e fundo
 * cinza, ao lado de campos brancos com contorno. Esta peça mantém o elemento
 * nativo (teclado, leitor de tela, a lista do sistema no celular e o
 * `selectOption` das specs continuam iguais) e só troca a pele: fundo branco,
 * contorno `--color-border-strong`, canto `--radius-md` e a seta da Phosphor.
 */
import * as React from "react";

import { CaretDown } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export const SeletorNativo = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(
  ({ className, children, ...props }, ref) => (
    <span className={cn("relative flex w-full", className)}>
      <select
        ref={ref}
        className={cn(
          // Desktop na escala da seção 29 do DESIGN.md: 36px e 14px, a mesma
          // medida do `Input` ao lado. No celular seguem 44px de alvo e 16px.
          "h-10 min-h-11 w-full appearance-none rounded-md border border-border-strong bg-surface py-2 pr-10 pl-3.5 lg:h-9 lg:min-h-0 lg:py-1.5",
          "text-base text-text md:text-[15px] lg:text-sm",
          "transition-[border-color,box-shadow] duration-fast ease-out hover:border-neutral-400",
          "focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:outline-hidden",
          "disabled:cursor-not-allowed disabled:opacity-50",
        )}
        {...props}
      >
        {children}
      </select>
      <CaretDown
        size={16}
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  ),
);
SeletorNativo.displayName = "SeletorNativo";
