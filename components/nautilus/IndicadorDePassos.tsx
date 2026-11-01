"use client";

/**
 * NAUTILUS: a régua de passos dos fluxos em passos da interface nova (campanha,
 * agente). Só desenha: quem usa decide a ordem, o rótulo e até onde dá para pular.
 */
import { Check } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface PassoDaRegua<T extends string> {
  id: T;
  /** Já passado por `t()` por quem chama. */
  rotulo: string;
}

export function IndicadorDePassos<T extends string>({
  passos,
  atual,
  liberado,
  onIr,
  rotulo,
}: {
  passos: readonly PassoDaRegua<T>[];
  atual: T;
  liberado: (passo: T) => boolean;
  onIr: (passo: T) => void;
  /** O nome da régua para leitor de tela. */
  rotulo: string;
}) {
  const indiceAtual = passos.findIndex((p) => p.id === atual);
  return (
    <ol
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${passos.length}, minmax(0, 1fr))` }}
      aria-label={rotulo}
      data-indicador-de-passos=""
    >
      {passos.map((passo, i) => {
        const feito = i < indiceAtual;
        const ativo = passo.id === atual;
        return (
          <li key={passo.id}>
            <button
              type="button"
              disabled={!ativo && !liberado(passo.id)}
              onClick={() => onIr(passo.id)}
              aria-current={ativo ? "step" : undefined}
              className={cn(
                "flex min-h-11 w-full flex-col items-start gap-1 border-t-2 pt-2 text-left text-sm transition-colors disabled:cursor-not-allowed",
                ativo
                  ? "border-primary font-semibold text-foreground"
                  : feito
                    ? "border-primary/50 text-foreground"
                    : "border-border text-muted-foreground",
              )}
            >
              <span className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                {feito ? <Check size={12} weight="bold" aria-hidden /> : null}
                {i + 1}
              </span>
              <span className="break-words leading-tight">{passo.rotulo}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
