"use client";

/**
 * Caixa de seleção (passo 1.4 do pós-virada).
 *
 * É o `<input type="checkbox">` do navegador, desenhado por cima. O nativo já
 * faz o que um componente próprio teria de imitar: espaço marca e desmarca,
 * entra na ordem do Tab, o leitor de tela anuncia "caixa de seleção, marcada",
 * o `<label>` em volta aumenta a área de clique e o formulário envia o valor.
 * O `indeterminate` (parte marcada) não existe como atributo de HTML: vai pela
 * propriedade do elemento, e o leitor anuncia "misto".
 */
import * as React from "react";

import { Check, Minus } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface CheckboxProps extends Omit<React.ComponentProps<"input">, "type"> {
  /** Parte marcada: numa lista, alguns itens marcados e outros não. */
  indeterminate?: boolean;
}

const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, indeterminate = false, ...props }, ref) => {
    const interno = React.useRef<HTMLInputElement>(null);
    React.useImperativeHandle(ref, () => interno.current as HTMLInputElement);
    React.useEffect(() => {
      if (interno.current) interno.current.indeterminate = indeterminate;
    }, [indeterminate]);
    return (
      <span className={cn("relative inline-flex size-4 shrink-0", className)}>
        <input
          ref={interno}
          type="checkbox"
          data-indeterminado={indeterminate ? "" : undefined}
          className={cn(
            "peer size-4 cursor-pointer appearance-none rounded-[5px] border border-border-strong bg-bg",
            "transition-colors duration-fast ease-out",
            "checked:border-accent checked:bg-accent data-indeterminado:border-accent data-indeterminado:bg-accent",
            "focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:ring-offset-1 focus-visible:outline-hidden",
            "disabled:cursor-not-allowed disabled:opacity-55",
            "aria-[invalid=true]:border-error",
            // 44 px de toque com dedo, como no interruptor.
            "pointer-coarse:before:absolute pointer-coarse:before:-inset-3.5 pointer-coarse:before:content-['']",
          )}
          {...props}
        />
        <Check
          aria-hidden
          weight="bold"
          className="pointer-events-none absolute inset-0 m-auto size-3 text-accent-foreground opacity-0 peer-checked:opacity-100 peer-data-indeterminado:opacity-0"
        />
        <Minus
          aria-hidden
          weight="bold"
          className="pointer-events-none absolute inset-0 m-auto size-3 text-accent-foreground opacity-0 peer-data-indeterminado:opacity-100"
        />
      </span>
    );
  },
);
Checkbox.displayName = "Checkbox";

export { Checkbox };
