"use client";

import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

import type { NumerosDoPeriodo } from "./numeros-do-periodo";
import type { VisaoDaAgenda } from "./tipos";

/** O nome do período quando o dia de hoje não está na grade. */
const ROTULO_DO_PERIODO: Record<VisaoDaAgenda, string> = {
  dia: "Neste dia",
  semana: "Nesta semana",
  mes: "Neste mês",
};

const ROTULO_DAS_FALTAS: Record<VisaoDaAgenda, string> = {
  dia: "Faltas no dia",
  semana: "Faltas na semana",
  mes: "Faltas no mês",
};

/**
 * A FAIXA DE NÚMEROS DO TOPO (base E, Etapa 7).
 *
 * Três cartões, e não os quatro do desenho: a ocupação pede a capacidade da
 * agenda, que esta tela não tem. Número sem base fica de fora.
 *
 * Carregando, cada cartão guarda a altura do número que vai chegar: a faixa
 * não pula quando o dado entra.
 */
export function NumerosDaAgenda({
  numeros,
  visao,
  hojeNaVisao,
  carregando = false,
  className,
}: {
  numeros: NumerosDoPeriodo;
  visao: VisaoDaAgenda;
  /** O dia de hoje está no período que a grade mostra. */
  hojeNaVisao: boolean;
  carregando?: boolean;
  className?: string;
}) {
  const t = useT();
  const primeiro = hojeNaVisao ? numeros.deHoje : numeros.marcados;

  return (
    <div
      data-testid="numeros-da-agenda"
      aria-busy={carregando || undefined}
      className={cn("grid grid-cols-3 gap-2 sm:gap-3", className)}
    >
      <Card className="px-3 py-2.5 sm:p-4" data-testid="numero-horarios">
        <p className="text-sm font-semibold text-foreground">
          {hojeNaVisao ? t("Hoje") : t(ROTULO_DO_PERIODO[visao])}
        </p>
        <Numero carregando={carregando} valor={primeiro}>
          <span className="text-sm text-muted-foreground">
            {primeiro === 1 ? t("horário") : t("horários")}
          </span>
        </Numero>
      </Card>

      <Card className="px-3 py-2.5 sm:p-4" data-testid="numero-a-confirmar">
        {/* Mesmo rótulo dos vizinhos, com um ponto âmbar para o aviso. Em
            selo, a linha ficava mais alta e o número descia 6px em relação ao
            "Hoje" e às "Faltas" ao lado. */}
        <p className="flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap text-foreground">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />
          {t("A confirmar")}
        </p>
        <Numero carregando={carregando} valor={numeros.aConfirmar} />
      </Card>

      <Card className="px-3 py-2.5 sm:p-4" data-testid="numero-faltas">
        <p className="text-sm font-semibold text-foreground">{t(ROTULO_DAS_FALTAS[visao])}</p>
        <Numero carregando={carregando} valor={numeros.faltas} />
      </Card>
    </div>
  );
}

function Numero({
  valor,
  carregando,
  children,
}: {
  valor: number;
  carregando: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="mt-2 flex h-8 items-baseline gap-2">
      {carregando ? (
        <Skeleton className="h-7 w-10 self-center bg-neutral-400" />
      ) : (
        <>
          <span className="ds-numero-medio text-foreground">{valor}</span>
          {children}
        </>
      )}
    </div>
  );
}
