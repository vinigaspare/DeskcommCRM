"use client";

/**
 * As peças de desenho que os formulários de Distribuição repetem (base E,
 * Etapa 9). Aqui só mora forma: o estado e a gravação continuam em cada
 * formulário, com a mesma chamada de antes.
 */
import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** O cartão de um assunto: a mesma caixa em todos os formulários da tela. */
export const CARTAO_DE_AJUSTE = "space-y-4 p-4 sm:p-5";

/** Título do cartão com a linha de explicação embaixo. Textos já traduzidos. */
export function CabecalhoDoCartao({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="space-y-1">
      <h3 className="ds-titulo-de-cartao">{titulo}</h3>
      {children ? (
        <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">{children}</p>
      ) : null}
    </div>
  );
}

/**
 * Uma linha de liga e desliga: o texto à esquerda e a chave à direita. O `id`
 * liga o rótulo à chave, então tocar no texto também liga.
 */
export function LinhaDeChave({
  id,
  testid,
  titulo,
  corpo,
  ligada,
  desligada = false,
  aoMudar,
  className,
}: {
  id: string;
  testid?: string;
  /** Já traduzido. */
  titulo: string;
  /** Já traduzido. */
  corpo?: string;
  ligada: boolean;
  desligada?: boolean;
  aoMudar: (ligada: boolean) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4", className)}>
      <div className="min-w-0 space-y-1">
        <Label htmlFor={id} className="block cursor-pointer text-sm leading-snug font-medium">
          {titulo}
        </Label>
        {corpo ? <p className="max-w-3xl text-xs text-muted-foreground">{corpo}</p> : null}
      </div>
      <Switch
        id={id}
        data-testid={testid}
        checked={ligada}
        disabled={desligada}
        onCheckedChange={aoMudar}
        className="mt-0.5"
      />
    </div>
  );
}
