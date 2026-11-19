"use client";

import { Badge, type BadgeProps } from "@/components/ui/badge";
import { LinhaDoTempo } from "@/components/ui/linha-do-tempo";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { Brain, Lightbulb, PuzzlePiece } from "@/lib/ui/icons";
import type { TimelineItem } from "@/lib/ai/evolution/aggregate";
import { useT } from "@/hooks/i18n/useT";

/**
 * A linha do tempo do aprendizado. Cada linha responde "o que entrou na cabeça do
 * agente, e quando" — por isso o rótulo do TIPO vem antes do título: sem ele, uma
 * lista de frases soltas não diz se aquilo foi uma regra que o dono escreveu, uma
 * melhoria que ele aprovou ou uma habilidade que instalou. Três origens diferentes,
 * três coisas diferentes a fazer se ele quiser mais.
 *
 * Base E: o fio, o ponto no grau 500 e os estados (carregando) são da
 * `LinhaDoTempo` da fundação. O item é daqui, e não o `ItemDaLinhaDoTempo`,
 * porque aquele corta o texto em uma linha só, e o título de uma regra ou de
 * uma melhoria precisa ser lido inteiro, também no celular. O tipo virou selo.
 */
const TIPOS: Record<
  TimelineItem["kind"],
  { rotulo: string; Icone: typeof Brain; selo: NonNullable<BadgeProps["variant"]> }
> = {
  memory: { rotulo: "Regra que você ensinou", Icone: Brain, selo: "default" },
  proposal: { rotulo: "Melhoria que você aprovou", Icone: Lightbulb, selo: "warning" },
  skill: { rotulo: "Habilidade instalada", Icone: PuzzlePiece, selo: "info" },
};

/**
 * O agregador corta o texto da proposta em 120 caracteres (`content.slice(0, 120)`),
 * e sem reticências a frase termina no meio de uma palavra — o dono do negócio lê
 * isso como texto corrompido, não como resumo. O acoplamento ao número 120 é
 * deliberado e está declarado aqui: é o único lugar onde dá para saber que houve
 * corte, porque o payload não carrega o comprimento original.
 */
const CORTE_DO_AGREGADOR = 120;

function titulo(t: string): string {
  return t.length >= CORTE_DO_AGREGADOR ? `${t.trimEnd()}…` : t;
}

function dia(s: string, idioma: string): string {
  // `s` já vem truncado em YYYY-MM-DD pelo agregador; o `T00:00:00Z` evita que o
  // browser leia a data como local e mostre o dia anterior a oeste de Greenwich.
  return new Date(`${s}T00:00:00Z`).toLocaleDateString(idioma, {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  });
}

export function EvolutionTimeline({
  items,
  carregando = false,
}: {
  items: TimelineItem[];
  carregando?: boolean;
}) {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  if (carregando) return <LinhaDoTempo carregando className="space-y-4" />;
  return (
    // A rolagem mora na caixa de fora: o fio da lista acompanha o conteúdo.
    <div className="max-h-96 overflow-y-auto pr-1">
      <LinhaDoTempo className="space-y-4">
        {items.map((it, i) => {
          const tipo = TIPOS[it.kind];
          return (
            <li key={`${it.day}-${it.kind}-${i}`} className="relative flex items-start gap-3">
              <span
                aria-hidden
                className="relative z-[1] mt-2 size-2.5 shrink-0 rounded-full bg-accent-500"
              />
              <span className="mt-0.5 shrink-0 rounded-full bg-accent-soft px-2.5 py-0.5 text-[13px] font-semibold text-accent-700 tabular-nums">
                {dia(it.day, tagDoIdioma)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] leading-snug font-semibold break-words text-foreground lg:text-sm">
                  {titulo(it.title)}
                </p>
                <Badge variant={tipo.selo} className="mt-1.5 whitespace-nowrap">
                  <tipo.Icone size={14} aria-hidden />
                  {t(tipo.rotulo)}
                </Badge>
              </div>
            </li>
          );
        })}
      </LinhaDoTempo>
    </div>
  );
}
