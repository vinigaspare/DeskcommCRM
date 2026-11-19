"use client";

import { addDays, format } from "date-fns";
import * as React from "react";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { CaretLeft, CaretRight } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/**
 * A FILEIRA DE DIAS DO CELULAR (base E, Agenda).
 *
 * No desenho o celular troca de dia tocando numa pílula ("seg 16", "ter 17"),
 * com o dia escolhido em azul, e não com setas e uma data por extenso. A fileira
 * mostra a semana do dia aberto e rola para o lado; nas pontas, duas setas
 * trocam de semana, porque sem elas o celular não sairia da semana corrente.
 *
 * Os dias nascem da ÂNCORA (`addDays`), e não de `startOfWeek`: a âncora fica ao
 * meio-dia do calendário que a grade desenha (`ancoraLocalDoDia`), e manter a
 * hora dela é o que impede a virada do horário de verão de pular um dia.
 */
export function FaixaDeDias({
  ancora,
  hoje,
  onEscolher,
  className,
}: {
  ancora: Date;
  /** `yyyy-MM-dd` do hoje DA ORGANIZAÇÃO. */
  hoje: string;
  onEscolher: (dia: Date) => void;
  className?: string;
}) {
  const t = useT();
  const localeDaData = useLocaleDeData();
  const inicio = addDays(ancora, -ancora.getDay());
  const dias = Array.from({ length: 7 }, (_, i) => addDays(inicio, i));
  const escolhido = format(ancora, "yyyy-MM-dd");
  const trilhoRef = React.useRef<HTMLDivElement>(null);

  // O dia aberto fica à vista: no sábado a pílula estaria fora da tela.
  //
  // A rolagem para no COMEÇO de uma pílula, nunca no meio dela: centrar o dia
  // aberto deixava uma lasca de 12px da pílula anterior na borda esquerda, que
  // parecia defeito de desenho. As posições são medidas pela caixa na tela (e
  // não por `offsetLeft`, que conta a partir de outro ancestral).
  React.useEffect(() => {
    const trilho = trilhoRef.current;
    const alvo = trilho?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!trilho || !alvo || trilho.scrollWidth <= trilho.clientWidth) return;
    const origem = trilho.getBoundingClientRect().left - trilho.scrollLeft;
    const inicioDe = (el: Element) => el.getBoundingClientRect().left - origem;
    const alvoInicio = inicioDe(alvo);
    const centrado = alvoInicio - (trilho.clientWidth - alvo.offsetWidth) / 2;
    const comecos = Array.from(trilho.children).map(inicioDe);
    const encaixe = comecos.filter((x) => x <= Math.max(0, centrado)).pop() ?? 0;
    trilho.scrollLeft = Math.max(0, encaixe);
  }, [escolhido]);

  const seta =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-foreground shadow-xs transition-colors duration-fast hover:bg-surface-elevated focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div data-testid="faixa-de-dias" className={cn("flex min-w-0 items-center gap-1.5", className)}>
      <button
        type="button"
        aria-label={t("Semana anterior")}
        onClick={() => onEscolher(addDays(ancora, -7))}
        className={seta}
      >
        <CaretLeft size={16} weight="bold" aria-hidden />
      </button>
      <div
        ref={trilhoRef}
        role="group"
        aria-label={t("Dia")}
        className="flex min-w-0 flex-1 snap-x snap-proximity [scrollbar-width:none] gap-2 overflow-x-auto py-1"
      >
        {dias.map((d) => {
          const chave = format(d, "yyyy-MM-dd");
          const ativo = chave === escolhido;
          return (
            <button
              key={chave}
              type="button"
              // `pilula-dia-`, e não `dia-`: o painel de marcar horário já chama
              // os dias do calendário dele de `dia-<data>`, e com as duas no
              // celular a mesma busca achava dois botões (E2E de 19/11/2026).
              data-testid={`pilula-dia-${chave}`}
              data-hoje={chave === hoje || undefined}
              aria-pressed={ativo}
              onClick={() => onEscolher(d)}
              className={cn(
                "inline-flex min-h-11 shrink-0 snap-start items-center gap-1 rounded-full px-4 text-[15px] tabular-nums lg:text-sm",
                "transition-[background-color,color,scale] duration-fast ease-out active:scale-[0.98]",
                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                ativo
                  ? "ds-pilula-ativa bg-accent font-semibold text-accent-foreground"
                  : cn(
                      "bg-surface text-foreground shadow-xs",
                      chave === hoje && "font-semibold text-accent-700",
                    ),
              )}
            >
              <span>{format(d, "EEE", { locale: localeDaData }).replace(".", "").slice(0, 3)}</span>
              <span>{format(d, "d")}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        aria-label={t("Próxima semana")}
        onClick={() => onEscolher(addDays(ancora, 7))}
        className={seta}
      >
        <CaretRight size={16} weight="bold" aria-hidden />
      </button>
    </div>
  );
}
