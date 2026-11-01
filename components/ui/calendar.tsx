"use client";

/**
 * Calendário (passo 1.4 do pós-virada).
 *
 * O padrão "seletor de data" da WAI-ARIA: o mês é uma grade (`role="grid"`) e
 * só um dia entra na ordem do Tab (o escolhido, senão hoje). Dentro dela, as
 * setas andam um dia ou uma semana, Home e End vão ao começo e ao fim da
 * semana, Page Up e Page Down trocam de mês, e Enter ou espaço escolhem. Cada
 * dia é um botão com a data por extenso no idioma da pessoa, e o nome do mês
 * é anunciado quando muda.
 */
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import * as React from "react";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { CaretLeft, CaretRight } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export function Calendar({
  value,
  onSelect,
  disabled,
  today = new Date(),
  className,
}: {
  value?: Date | null;
  onSelect: (dia: Date) => void;
  /** Dias que não se escolhem (passado, folga). Continuam visíveis e anunciados. */
  disabled?: (dia: Date) => boolean;
  /** Injetado nos testes; na tela, o relógio. */
  today?: Date;
  className?: string;
}) {
  const t = useT();
  const locale = useLocaleDeData();
  const base = React.useId();
  const [foco, setFoco] = React.useState<Date>(value ?? today);
  // Ref e não estado: o foco é efeito da troca de dia, não motivo de nova renderização.
  const deveFocar = React.useRef(false);
  const grade = React.useRef<HTMLTableElement>(null);
  const mes = startOfMonth(foco);
  const inicio = startOfWeek(mes, { locale });
  const fim = endOfWeek(endOfMonth(mes), { locale });
  const dias: Date[] = [];
  for (let d = inicio; d <= fim; d = addDays(d, 1)) dias.push(d);
  const semanas = Array.from({ length: dias.length / 7 }, (_, i) => dias.slice(i * 7, i * 7 + 7));
  const idTitulo = `${base}-mes`;

  React.useEffect(() => {
    if (!deveFocar.current) return;
    deveFocar.current = false;
    grade.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
  }, [foco]);

  const mover = (novo: Date) => {
    deveFocar.current = true;
    setFoco(novo);
  };

  const aoTeclar = (e: React.KeyboardEvent, dia: Date) => {
    const mapa: Record<string, () => Date> = {
      ArrowRight: () => addDays(dia, 1),
      ArrowLeft: () => addDays(dia, -1),
      ArrowDown: () => addDays(dia, 7),
      ArrowUp: () => addDays(dia, -7),
      Home: () => startOfWeek(dia, { locale }),
      End: () => endOfWeek(dia, { locale }),
      PageDown: () => addMonths(dia, 1),
      PageUp: () => addMonths(dia, -1),
    };
    const destino = mapa[e.key];
    if (!destino) return;
    e.preventDefault();
    mover(destino());
  };

  return (
    <div className={cn("inline-flex flex-col gap-2 rounded-lg border border-border bg-surface p-3", className)}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label={t("Mês anterior")}
          onClick={() => setFoco(addMonths(foco, -1))}
          className="rounded-sm p-1.5 text-text-muted hover:bg-surface-elevated hover:text-text focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden"
        >
          <CaretLeft aria-hidden className="size-4" />
        </button>
        <p id={idTitulo} aria-live="polite" className="text-sm font-semibold text-text first-letter:uppercase">
          {format(mes, "LLLL yyyy", { locale })}
        </p>
        <button
          type="button"
          aria-label={t("Próximo mês")}
          onClick={() => setFoco(addMonths(foco, 1))}
          className="rounded-sm p-1.5 text-text-muted hover:bg-surface-elevated hover:text-text focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden"
        >
          <CaretRight aria-hidden className="size-4" />
        </button>
      </div>
      <table ref={grade} role="grid" aria-labelledby={idTitulo} className="border-collapse">
        <thead>
          <tr>
            {semanas[0]!.map((d) => (
              <th key={d.toISOString()} scope="col" abbr={format(d, "EEEE", { locale })} className="pb-1 text-center text-xs font-medium text-text-muted">
                {format(d, "EEEEE", { locale })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {semanas.map((semana) => (
            <tr key={semana[0]!.toISOString()}>
              {semana.map((dia) => {
                const escolhido = value ? isSameDay(dia, value) : false;
                const desligado = disabled?.(dia) ?? false;
                const doMes = isSameMonth(dia, mes);
                return (
                  <td key={dia.toISOString()} role="gridcell" aria-selected={escolhido} className="p-0.5">
                    <button
                      type="button"
                      tabIndex={isSameDay(dia, foco) ? 0 : -1}
                      aria-label={format(dia, "PPPP", { locale })}
                      aria-current={isSameDay(dia, today) ? "date" : undefined}
                      aria-disabled={desligado || undefined}
                      onClick={() => {
                        setFoco(dia);
                        if (!desligado) onSelect(dia);
                      }}
                      onKeyDown={(e) => aoTeclar(e, dia)}
                      className={cn(
                        "flex size-9 items-center justify-center rounded-md text-sm tabular-nums",
                        "focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden",
                        doMes ? "text-text" : "text-text-subtle",
                        !escolhido && !desligado && "hover:bg-surface-elevated",
                        isSameDay(dia, today) && !escolhido && "font-semibold text-accent",
                        escolhido && "bg-accent font-semibold text-accent-foreground",
                        desligado && "cursor-not-allowed line-through opacity-50",
                      )}
                    >
                      {format(dia, "d")}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
