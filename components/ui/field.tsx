"use client";

/**
 * Campo de formulário com o erro embaixo (passo 1.4 do pós-virada).
 *
 * Junta rótulo, controle, dica e erro, e liga os quatro para o leitor de tela:
 * o rótulo nomeia o controle (`htmlFor`), a dica e o erro entram no
 * `aria-describedby`, e com erro o controle ganha `aria-invalid` (a borda
 * vermelha do `Input` sai disso). O erro aparece logo abaixo do campo, no
 * lugar da dica, e é anunciado quando surge (`role="alert"`). Erro só no toast
 * some antes de a pessoa achar o campo.
 */
import * as React from "react";

import { Warning } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export function Field({
  label,
  hint,
  error,
  required = false,
  className,
  children,
}: {
  label: React.ReactNode;
  /** Explicação curta, sempre visível enquanto não há erro. */
  hint?: React.ReactNode;
  /** Mensagem de erro já traduzida. Vazio ou ausente = campo válido. */
  error?: React.ReactNode;
  /** Mostra o asterisco; quem valida continua sendo o formulário. */
  required?: boolean;
  className?: string;
  /** Um controle só (`Input`, `Textarea`, `select`...). */
  children: React.ReactElement<Record<string, unknown>>;
}) {
  const base = React.useId();
  const controle = React.Children.only(children);
  const id = (controle.props.id as string | undefined) ?? `${base}-campo`;
  const idDica = hint ? `${base}-dica` : undefined;
  const idErro = error ? `${base}-erro` : undefined;
  const descrito = [controle.props["aria-describedby"], idErro ?? idDica].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
        {required ? (
          <span aria-hidden className="ml-0.5 text-error-fg">
            *
          </span>
        ) : null}
      </label>
      {React.cloneElement(controle, {
        id,
        "aria-describedby": descrito,
        "aria-invalid": error ? true : controle.props["aria-invalid"],
        "aria-required": required || controle.props["aria-required"] || undefined,
      })}
      {error ? (
        <p id={idErro} role="alert" className="flex items-start gap-1 text-xs leading-4 text-error-fg">
          <Warning aria-hidden weight="fill" className="mt-px size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={idDica} className="text-xs leading-4 text-text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
