"use client";

/**
 * Opção única (passo 1.4 do pós-virada).
 *
 * Um `role="radiogroup"` com `<input type="radio">` do navegador, todos com o
 * mesmo `name`. As setas andam entre as opções e marcam, o Tab entra só na
 * marcada e sai do grupo, e o leitor de tela diz "2 de 3". Tudo isso é do
 * navegador; aqui fica o desenho e o nome do grupo.
 */
import * as React from "react";

import { cn } from "@/lib/utils";

interface ContextoDoGrupo {
  name: string;
  value: string | undefined;
  onValueChange: ((valor: string) => void) | undefined;
  disabled: boolean;
}

const Contexto = React.createContext<ContextoDoGrupo | null>(null);

export interface RadioGroupProps extends Omit<React.ComponentProps<"div">, "onChange"> {
  value?: string;
  onValueChange?: (valor: string) => void;
  /** Nome do campo no formulário. Sem ele, um nome único da tela. */
  name?: string;
  disabled?: boolean;
  /** O grupo precisa de nome para o leitor: `aria-label` ou `aria-labelledby`. */
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

function RadioGroup({ value, onValueChange, name, disabled = false, className, children, ...props }: RadioGroupProps) {
  const automatico = React.useId();
  return (
    <Contexto.Provider value={{ name: name ?? automatico, value, onValueChange, disabled }}>
      <div role="radiogroup" aria-disabled={disabled || undefined} className={cn("flex flex-col gap-2", className)} {...props}>
        {children}
      </div>
    </Contexto.Provider>
  );
}

export interface RadioGroupItemProps extends Omit<React.ComponentProps<"input">, "type" | "name" | "onChange"> {
  value: string;
  /** Texto ao lado; sem ele, quem chama põe um `<label htmlFor>` próprio. */
  label?: React.ReactNode;
  /** Linha de explicação abaixo do texto. */
  description?: React.ReactNode;
}

function RadioGroupItem({ value, label, description, className, id, disabled, ...props }: RadioGroupItemProps) {
  const grupo = React.useContext(Contexto);
  if (!grupo) throw new Error("RadioGroupItem fora de RadioGroup");
  const automatico = React.useId();
  const idDoCampo = id ?? automatico;
  const desligado = disabled || grupo.disabled;
  const circulo = (
    <span className="relative mt-0.5 inline-flex size-4 shrink-0">
      <input
        id={idDoCampo}
        type="radio"
        name={grupo.name}
        value={value}
        checked={grupo.value === undefined ? undefined : grupo.value === value}
        disabled={desligado}
        onChange={() => grupo.onValueChange?.(value)}
        aria-describedby={description ? `${idDoCampo}-explica` : undefined}
        className={cn(
          "peer size-4 cursor-pointer appearance-none rounded-full border border-border-strong bg-bg",
          "transition-colors duration-fast ease-out checked:border-accent",
          "focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:ring-offset-1 focus-visible:outline-hidden",
          "disabled:cursor-not-allowed disabled:opacity-55",
          "pointer-coarse:before:absolute pointer-coarse:before:-inset-3.5 pointer-coarse:before:content-['']",
        )}
        {...props}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 m-auto size-2 rounded-full bg-accent opacity-0 peer-checked:opacity-100"
      />
    </span>
  );
  if (!label) return <span className={className}>{circulo}</span>;
  // A explicação fica FORA do <label>: dentro dele, ela entraria no nome da
  // opção e o leitor diria "Anual Dois meses de graça" como se fosse um rótulo só.
  return (
    <div className={cn("flex items-start gap-2 text-sm text-text", desligado && "opacity-55", className)}>
      {circulo}
      <div className="flex flex-col">
        <label htmlFor={idDoCampo} className={desligado ? "cursor-not-allowed" : "cursor-pointer"}>
          {label}
        </label>
        {description ? (
          <span id={`${idDoCampo}-explica`} className="text-xs text-text-muted">
            {description}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export { RadioGroup, RadioGroupItem };
