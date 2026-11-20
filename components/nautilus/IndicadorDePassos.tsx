"use client";

/**
 * NAUTILUS: a régua de passos dos fluxos em passos da interface nova (campanha,
 * agente, chat do site, prospecção). Só desenha: quem usa decide a ordem, o
 * rótulo e até onde dá para pular.
 *
 * Revisão visual de 18/11/2026, lote 3 (como no desenho aprovado):
 * - no computador, pílulas ligadas por fio. O passo atual é a pílula azul cheia
 *   (grau 600, DESIGN.md 5.1) com o número num círculo branco; o feito é pílula
 *   branca com o visto; o próximo é pílula cinza. Antes eram barras de 4px em
 *   cima de círculos numerados, sem pílula e sem fio;
 * - `compacto` é a régua baixa que mora ao lado de outra peça (Prospecção, com o
 *   selo da chave): o número vai no texto e o visto vira ícone;
 * - no celular a régua vira o chip cinza "2 de 3 · Colar no site". O chip é um
 *   `<select>` nativo com a seta: sem ele a pessoa perderia o caminho de volta
 *   aos passos anteriores, que no computador são as pílulas.
 */
import { CaretDown, Check, CheckCircle } from "@/lib/ui/icons";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

export interface PassoDaRegua<T extends string> {
  id: T;
  /** Já passado por `t()` por quem chama. */
  rotulo: string;
}

interface PropsDaRegua<T extends string> {
  passos: readonly PassoDaRegua<T>[];
  atual: T;
  liberado: (passo: T) => boolean;
  onIr: (passo: T) => void;
  /** O nome da régua para leitor de tela. */
  rotulo: string;
}

/**
 * O passo aberto em chip: "2 de 3 · Colar no site". É a régua do celular, e
 * quem quer o chip dentro do cartão (chat do site) o desenha lá, com
 * `IndicadorDePassos semChip` acima.
 */
export function PassoEmChip<T extends string>({
  passos,
  atual,
  liberado,
  onIr,
  rotulo,
  className,
}: PropsDaRegua<T> & { className?: string }) {
  const t = useT();
  const deTotal = (i: number) =>
    t("{feitos} de {total}")
      .replace("{feitos}", String(i + 1))
      .replace("{total}", String(passos.length));
  return (
    <span
      className={cn("relative inline-flex max-w-full self-start", className)}
      data-passo-em-chip=""
    >
      <select
        value={atual}
        onChange={(e) => onIr(e.target.value as T)}
        aria-label={rotulo}
        className={cn(
          // 16px: campo com menos que isso faz o iPhone dar zoom ao focar.
          // Branco com sombra curta sobre o fundo cinza (lote 5): cinza sobre cinza
          // lia como controle desligado.
          "min-h-11 max-w-full cursor-pointer appearance-none truncate rounded-full bg-surface py-2 pr-9 pl-4 shadow-xs",
          "text-base font-semibold text-neutro-fg tabular-nums",
          "transition-colors duration-fast hover:bg-surface-elevated",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
        )}
      >
        {passos.map((p, i) => (
          <option key={p.id} value={p.id} disabled={p.id !== atual && !liberado(p.id)}>
            {`${deTotal(i)} · ${p.rotulo}`}
          </option>
        ))}
      </select>
      <CaretDown
        size={14}
        weight="bold"
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-neutro-fg"
      />
    </span>
  );
}

export function IndicadorDePassos<T extends string>({
  passos,
  atual,
  liberado,
  onIr,
  rotulo,
  compacto = false,
  semChip = false,
  className,
}: PropsDaRegua<T> & {
  /** A régua baixa, sem o círculo do número: a que divide a linha com outra peça. */
  compacto?: boolean;
  /** Quem desenha o `PassoEmChip` em outro lugar no celular (dentro do cartão). */
  semChip?: boolean;
  /** Vai na lista das pílulas: `md:justify-center` para centrar, como no chat do site. */
  className?: string;
}) {
  const indiceAtual = passos.findIndex((p) => p.id === atual);
  return (
    <>
      <ol
        className={cn("flex min-w-0 items-center max-md:hidden", className)}
        aria-label={rotulo}
        data-indicador-de-passos=""
      >
        {passos.map((passo, i) => {
          const feito = i < indiceAtual;
          const ativo = passo.id === atual;
          return (
            <li key={passo.id} className="flex min-w-0 items-center">
              {i > 0 ? (
                // O fio que liga as pílulas: encolhe antes delas quando falta largura.
                <span
                  aria-hidden
                  className={cn(
                    "mx-2 h-px shrink bg-border-strong",
                    compacto ? "w-4 lg:w-5" : "w-4 lg:w-10 xl:w-20",
                  )}
                />
              ) : null}
              <button
                type="button"
                disabled={!ativo && !liberado(passo.id)}
                onClick={() => onIr(passo.id)}
                aria-current={ativo ? "step" : undefined}
                className={cn(
                  "flex min-h-11 min-w-0 items-center rounded-full text-left font-semibold whitespace-nowrap",
                  "transition-colors duration-fast",
                  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg focus-visible:outline-hidden",
                  "disabled:cursor-not-allowed",
                  compacto
                    ? "gap-2 px-4 text-[15px] lg:min-h-9 lg:px-3.5 lg:text-sm"
                    : "gap-2.5 py-1.5 pr-4 pl-1.5 text-[15px] lg:min-h-10 lg:text-sm",
                  ativo
                    ? "bg-accent-50 text-accent-700 shadow-xs"
                    : feito
                      ? // Branca com sombra curta sobre o fundo; cinza claro dentro de cartão.
                        "ds-botao-secundario text-foreground"
                      : "bg-neutro-bg text-neutro-fg enabled:hover:bg-trilho",
                )}
              >
                {compacto ? (
                  <>
                    {feito ? (
                      <CheckCircle size={20} aria-hidden className="shrink-0 text-accent-500" />
                    ) : null}
                    <span className="min-w-0 truncate">
                      <span className="tabular-nums">{i + 1}</span> {passo.rotulo}
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      aria-hidden={feito || undefined}
                      className={cn(
                        "grid size-9 shrink-0 place-items-center rounded-full text-[15px] font-semibold tabular-nums lg:size-7 lg:text-[13px]",
                        ativo
                          ? "bg-surface text-accent-700"
                          : feito
                            ? "bg-accent-500 text-white"
                            : "bg-surface text-neutro-fg",
                      )}
                    >
                      {feito ? <Check size={16} weight="bold" /> : i + 1}
                    </span>
                    <span className="min-w-0 truncate">{passo.rotulo}</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {semChip ? null : (
        <PassoEmChip
          passos={passos}
          atual={atual}
          liberado={liberado}
          onIr={onIr}
          rotulo={rotulo}
          className="md:hidden"
        />
      )}
    </>
  );
}
