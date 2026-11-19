/**
 * NAUTILUS, base E: O CARTÃO DE NÚMERO.
 *
 * Rótulo pequeno, ícone de linha no canto, número grande em peso leve com
 * algarismo tabular e, embaixo ou ao lado, o que dá sentido ao número: um selo
 * (verde para alta, âmbar para alerta, vermelho para crítico, neutro para o
 * resto), uma linha de apoio ou um anel de progresso.
 *
 * É o cartão do Início ("Novos contatos", "Esperando resposta"), do Radar
 * ("Crítico", "Valor em risco") e de todo painel das outras abas.
 *
 * Com `href` o cartão inteiro leva ao lugar onde o número se resolve: número
 * sem lugar para agir é enfeite. Estados: repouso, hover, pressionado e foco
 * (quando navega), `falhou` (a leitura não veio: diz isso em vez de mostrar zero)
 * e `carregando` (esqueleto no lugar do número).
 */
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";

import { cn } from "@/lib/utils";

export function CartaoDeNumero({
  rotulo,
  icone: Icone,
  valor,
  apoio,
  selo,
  aoLado,
  href,
  falhou,
  carregando = false,
  className,
}: {
  rotulo: string;
  icone?: ComponentType<{ size?: number; "aria-hidden"?: boolean; className?: string }>;
  /** O número já formatado: "23", "R$ 48.720". */
  valor: string;
  /** Linha cinza embaixo do número: "81% da meta de R$ 60.000". */
  apoio?: ReactNode;
  /** O selo embaixo ou ao lado do número. */
  selo?: ReactNode;
  /** O que fica à direita do número: o anel de progresso. */
  aoLado?: ReactNode;
  href?: string;
  /** Texto de quando a leitura falhou. Com ele, o número não aparece. */
  falhou?: string;
  carregando?: boolean;
  className?: string;
}) {
  const corpo = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm leading-snug font-medium text-foreground md:text-[15px] md:font-semibold lg:text-sm">
          {rotulo}
        </p>
        {Icone ? <Icone size={20} aria-hidden className="shrink-0 text-muted-foreground" /> : null}
      </div>
      {falhou ? (
        <p className="mt-3 text-[13px] leading-snug text-muted-foreground">{falhou}</p>
      ) : carregando ? (
        <div className="ds-esqueleto mt-3 h-10 w-24 rounded-md" aria-hidden />
      ) : (
        <div className="mt-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {/* Mais de seis caracteres é dinheiro ("R$ 48.720"): desce um degrau
                de tamanho em vez de cortar o número com reticências. */}
            <p
              className="ds-numero-grande whitespace-nowrap text-foreground"
              data-comprido={valor.length > 6 ? "" : undefined}
            >
              {valor}
            </p>
            {apoio ? (
              <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">{apoio}</p>
            ) : null}
            {selo ? <div className="mt-2 flex flex-wrap gap-1.5">{selo}</div> : null}
          </div>
          {aoLado ? <div className="shrink-0">{aoLado}</div> : null}
        </div>
      )}
    </>
  );
  const classe = cn(
    "block min-w-0 rounded-xl bg-surface p-4 shadow-sm sm:p-5",
    href &&
      "transition-[box-shadow,scale] duration-fast ease-out hover:shadow-md active:scale-[0.99] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
    className,
  );
  return href ? (
    <Link href={href} className={classe} aria-busy={carregando || undefined}>
      {corpo}
    </Link>
  ) : (
    <div className={classe} aria-busy={carregando || undefined}>
      {corpo}
    </div>
  );
}
