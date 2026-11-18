/**
 * BARRA E ANEL DE PROGRESSO (base E, DESIGN.md 9).
 *
 * Grau 500 da régua sobre o trilho (`--color-trilho`), pontas arredondadas. O
 * 500 é o azul do desenho e serve aqui porque não leva texto pequeno em cima.
 *
 * Os dois recebem `valor` e `maximo` e anunciam `role="progressbar"`. Sem
 * `valor` (ainda carregando) o trilho aparece vazio e pulsando, com `aria-busy`.
 * `tom` troca a cor para os estados: `sucesso` quando a meta foi batida,
 * `alerta` quando está atrás. Cor de aviso não vira cor de botão, mas é cor de
 * medida.
 */
import * as React from "react";

import { cn } from "@/lib/utils";

type Tom = "destaque" | "sucesso" | "alerta" | "erro";

const FUNDO_DO_TOM: Record<Tom, string> = {
  destaque: "bg-accent-500",
  sucesso: "bg-success",
  alerta: "bg-warning",
  erro: "bg-error",
};
const TRACO_DO_TOM: Record<Tom, string> = {
  destaque: "stroke-accent-500",
  sucesso: "stroke-success",
  alerta: "stroke-warning",
  erro: "stroke-error",
};

function fracao(valor: number | undefined, maximo: number): number {
  if (valor === undefined || !Number.isFinite(valor) || maximo <= 0) return 0;
  return Math.min(1, Math.max(0, valor / maximo));
}

export function BarraDeProgresso({
  valor,
  maximo = 100,
  rotulo,
  tom = "destaque",
  className,
}: {
  /** Sem valor, a barra mostra que está carregando. */
  valor?: number;
  maximo?: number;
  /** Nome da medida para leitor de tela: "Novo contato". */
  rotulo: string;
  tom?: Tom;
  className?: string;
}) {
  const f = fracao(valor, maximo);
  const carregando = valor === undefined;
  return (
    <div
      role="progressbar"
      aria-label={rotulo}
      aria-valuemin={0}
      aria-valuemax={maximo}
      aria-valuenow={carregando ? undefined : valor}
      aria-busy={carregando || undefined}
      className={cn("h-2.5 w-full overflow-hidden rounded-full bg-trilho", carregando && "animate-pulse", className)}
    >
      {/* `scale-x` e não `width`: a barra cresce sem refazer layout. */}
      <div
        className={cn("h-full w-full origin-left rounded-full transition-[scale] duration-slow ease-out", FUNDO_DO_TOM[tom])}
        style={{ scale: `${f} 1` }}
      />
    </div>
  );
}

export function AnelDeProgresso({
  valor,
  maximo = 100,
  rotulo,
  tamanho = 72,
  espessura = 8,
  tom = "destaque",
  children,
  className,
}: {
  valor?: number;
  maximo?: number;
  rotulo: string;
  /** Diâmetro em px. */
  tamanho?: number;
  espessura?: number;
  tom?: Tom;
  /** O que vai no meio: normalmente a porcentagem. */
  children?: React.ReactNode;
  className?: string;
}) {
  const f = fracao(valor, maximo);
  const carregando = valor === undefined;
  const raio = (tamanho - espessura) / 2;
  const volta = 2 * Math.PI * raio;
  return (
    <div
      role="progressbar"
      aria-label={rotulo}
      aria-valuemin={0}
      aria-valuemax={maximo}
      aria-valuenow={carregando ? undefined : valor}
      aria-busy={carregando || undefined}
      className={cn("relative inline-grid shrink-0 place-items-center", carregando && "animate-pulse", className)}
      style={{ width: tamanho, height: tamanho }}
    >
      {/* Gira -90 graus para o traço começar no alto. */}
      <svg width={tamanho} height={tamanho} viewBox={`0 0 ${tamanho} ${tamanho}`} className="-rotate-90" aria-hidden>
        <circle cx={tamanho / 2} cy={tamanho / 2} r={raio} fill="none" strokeWidth={espessura} className="stroke-trilho" />
        <circle
          cx={tamanho / 2}
          cy={tamanho / 2}
          r={raio}
          fill="none"
          strokeWidth={espessura}
          strokeLinecap="round"
          strokeDasharray={volta}
          strokeDashoffset={volta * (1 - f)}
          className={cn("ds-anel-valor", TRACO_DO_TOM[tom])}
        />
      </svg>
      {children ? (
        <span className="absolute inset-0 grid place-items-center text-[13px] font-semibold tabular-nums text-foreground">{children}</span>
      ) : null}
    </div>
  );
}
