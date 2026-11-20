"use client";

/**
 * O MÊS EM PÍLULA, NO IDIOMA DA TELA (revisão visual de 18/11/2026).
 *
 * O campo `type="month"` do navegador aparecia em inglês ("November 2026"), com
 * o ícone de calendário do sistema. O desenho aprovado tem uma pílula cinza
 * "Novembro de 2026". Esta peça é um `<select>` nativo com essa pele: o teclado,
 * o leitor de tela e a lista do sistema no celular continuam funcionando, e o
 * valor é o mesmo "AAAA-MM" que o campo antigo entregava.
 *
 * Oferece doze meses para trás e doze para a frente do valor atual.
 */
import * as React from "react";

import { tagDeIdioma } from "@/lib/i18n/datas";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { CaretDown } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

const MESES_EM_VOLTA = 12;

/** "2026-11" → os meses em volta, do mais antigo ao mais novo. */
export function mesesEmVolta(valor: string, quantos = MESES_EM_VOLTA): string[] {
  const [ano, mes] = valor.split("-").map((n) => Number.parseInt(n, 10));
  if (!ano || !mes) return [valor];
  const base = ano * 12 + (mes - 1);
  return Array.from({ length: quantos * 2 + 1 }, (_, i) => {
    const total = base - quantos + i;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
  });
}

/** "2026-11" → "Novembro de 2026" no idioma da tela. */
export function nomeDoMes(valor: string, tag: string): string {
  const [ano, mes] = valor.split("-").map((n) => Number.parseInt(n, 10));
  if (!ano || !mes) return valor;
  const texto = new Intl.DateTimeFormat(tag, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(ano, mes - 1, 1)));
  return texto.charAt(0).toLocaleUpperCase(tag) + texto.slice(1);
}

export function SeletorDeMes({
  value,
  onChange,
  className,
  ...props
}: Omit<React.ComponentProps<"select">, "value" | "onChange"> & {
  /** "AAAA-MM". */
  value: string;
  onChange: (valor: string) => void;
}) {
  const tag = tagDeIdioma(useIdioma());
  const meses = React.useMemo(() => mesesEmVolta(value), [value]);
  return (
    <span className={cn("relative inline-flex", className)}>
      <select
        {...props}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          // Desktop: 36px e 14px, a escala da seção 29 do DESIGN.md.
          "h-11 w-full appearance-none rounded-full border-0 bg-surface-elevated py-2 pr-10 pl-4 lg:h-9 lg:py-1.5",
          "text-base font-medium text-text md:text-[15px] lg:text-sm",
          "transition-colors duration-fast hover:bg-neutral-200",
          "focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:outline-hidden",
          "disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        {meses.map((m) => (
          <option key={m} value={m}>
            {nomeDoMes(m, tag)}
          </option>
        ))}
      </select>
      <CaretDown
        size={16}
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  );
}
