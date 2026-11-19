"use client";

/**
 * O caminho do cliente novo, em desenho (base E, Etapa 9).
 *
 * Só mostra o que a tela já sabe: o modo escolhido no formulário (muda na hora,
 * antes de salvar, como o resto do rascunho) e as pessoas que podem receber, as
 * mesmas que a seção "Responsáveis por número" lista. Não é uma segunda regra:
 * quem decide de verdade continua sendo o roteador, com a disponibilidade, o
 * horário e os responsáveis de cada número.
 */
import Link from "next/link";
import type { ComponentType } from "react";

import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { useT } from "@/hooks/i18n/useT";
import type { RoutingMode } from "@/lib/schemas/routing";
import { ArrowRight, ArrowsClockwise, ChartBar, ChatCircle, Tray } from "@/lib/ui/icons";

type Icone = ComponentType<{ size?: number; "aria-hidden"?: boolean; className?: string }>;

const ROTULO_DO_MODO = {
  manual: "Fila aberta",
  round_robin: "Rodízio",
  load: "Menor carga",
} as const satisfies Record<RoutingMode, string>;

const ICONE_DO_MODO: Record<RoutingMode, Icone> = {
  manual: Tray,
  round_robin: ArrowsClockwise,
  load: ChartBar,
};

/** Quantas pessoas cabem no desenho antes do "+N". */
const MAXIMO_DE_PESSOAS = 5;

const PILULA =
  "inline-flex min-h-11 items-center gap-2 rounded-full lg:min-h-8 bg-surface-elevated px-3.5 text-sm font-medium whitespace-nowrap";

function Seta() {
  return <ArrowRight size={16} aria-hidden className="shrink-0 text-accent-500 max-sm:rotate-90" />;
}

export function CaminhoDoClienteNovo({
  modo,
  membros,
}: {
  modo: RoutingMode;
  membros: readonly { id: string; name: string }[];
}) {
  const t = useT();
  const IconeDoModo = ICONE_DO_MODO[modo];
  const visiveis = membros.slice(0, MAXIMO_DE_PESSOAS);
  const resto = membros.length - visiveis.length;

  return (
    <ol
      aria-label={t("Caminho do cliente novo")}
      data-testid="caminho-do-cliente-novo"
      data-modo={modo}
      // No celular, um passo por linha com a seta para baixo: em fila, a quebra
      // deixava uma seta abrindo a segunda linha sozinha (revisão de 19/11/2026).
      className="flex flex-wrap items-center gap-x-2 gap-y-3 max-sm:flex-col max-sm:items-start"
    >
      {/* A seta vai junto do passo que ela aponta: quando a fila quebra no
          celular, ela desce com ele em vez de ficar pendurada no fim da linha. */}
      <li className={PILULA}>
        <ChatCircle size={18} aria-hidden className="text-accent-500" />
        {t("Cliente novo")}
      </li>
      <li className="flex items-center gap-2">
        <Seta />
        <span className={PILULA}>
          <IconeDoModo size={18} aria-hidden className="text-accent-500" />
          {t(ROTULO_DO_MODO[modo])}
        </span>
      </li>
      {modo === "manual" ? (
        <li className="flex items-center gap-2">
          <Seta />
          <span className={PILULA}>{t("Quem assumir primeiro")}</span>
        </li>
      ) : membros.length === 0 ? (
        <li className="flex items-center gap-2 text-sm text-muted-foreground">
          <Seta />
          <span className="min-w-0">
            {t("Nenhum atendente ativo na equipe.")}{" "}
            <Link href="/app/team" className="font-medium text-accent underline underline-offset-4">
              {t("Abrir a equipe")}
            </Link>
          </span>
        </li>
      ) : (
        <li className="flex items-center gap-2">
          <Seta />
          <ul className="flex flex-wrap items-start gap-3" aria-label={t("Quem pode receber")}>
            {visiveis.map((m) => (
              <li key={m.id} className="flex w-14 flex-col items-center gap-1 text-center">
                <AvatarDoContato nome={m.name} className="size-10" />
                <span className="w-full truncate text-xs">{m.name.split(/\s+/)[0]}</span>
              </li>
            ))}
            {resto > 0 ? (
              <li className="grid size-10 place-items-center rounded-full bg-surface-elevated text-xs font-semibold text-muted-foreground">
                +{resto}
              </li>
            ) : null}
          </ul>
        </li>
      )}
    </ol>
  );
}
