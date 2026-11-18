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
      className="grid gap-2 max-sm:flex"
      style={{ gridTemplateColumns: `repeat(${passos.length}, minmax(0, 1fr))` }}
      aria-label={rotulo}
      data-indicador-de-passos=""
    >
      {passos.map((passo, i) => {
        const feito = i < indiceAtual;
        const ativo = passo.id === atual;
        return (
          <li key={passo.id} className={cn("min-w-0", ativo ? "max-sm:flex-1" : "max-sm:shrink-0")}>
            {/* No celular só o passo atual mostra o nome; os outros ficam no número. */}
            <button
              type="button"
              disabled={!ativo && !liberado(passo.id)}
              onClick={() => onIr(passo.id)}
              aria-current={ativo ? "step" : undefined}
              className={cn(
                // Base E (DESIGN.md 9): o passo atual no grau 600, os feitos com
                // a marca de visto, os próximos em neutro.
                "group flex min-h-11 w-full min-w-0 flex-col items-start gap-2 rounded-md text-left text-sm transition-colors duration-fast",
                "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
                ativo ? "font-semibold text-foreground" : feito ? "text-foreground" : "text-muted-foreground",
              )}
            >
              <span aria-hidden className={cn("h-1 w-full rounded-full", ativo || feito ? "bg-accent-500" : "bg-trilho")} />
              <span className="flex w-full min-w-0 items-center gap-2">
                <span
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums",
                    ativo
                      ? "bg-accent text-accent-foreground"
                      : feito
                        ? "bg-accent-soft text-accent-700"
                        : "bg-neutro-bg text-neutro-fg",
                  )}
                >
                  {feito ? <Check size={12} weight="bold" aria-hidden /> : i + 1}
                </span>
                <span className={cn("min-w-0 truncate leading-tight", !ativo && "max-sm:sr-only")}>{passo.rotulo}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
