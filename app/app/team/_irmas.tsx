"use client";

/**
 * A fileira de telas irmãs de Equipe (base E, Etapa 9): Equipe e Distribuição.
 *
 * As duas rotas continuam existindo e sendo destino do catálogo; aqui só mora o
 * controle segmentado de links que as duas repetem no alto, no mesmo desenho de
 * `app/app/settings/tenant/_irmas.tsx`.
 *
 * Quem decide se a irmã aparece é a página (servidor), com a MESMA régua de
 * papel da rota de lá: Equipe abre para qualquer pessoa da empresa, Distribuição
 * só para gerente ou acima. Sem irmã para mostrar a fileira não desenha nada,
 * porque um controle de uma opção só não troca coisa nenhuma.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

export type TelaDaEquipe = "equipe" | "distribuicao";

const TELAS: readonly { id: TelaDaEquipe; href: string }[] = [
  { id: "equipe", href: "/app/team" },
  { id: "distribuicao", href: "/app/settings/atendimento" },
];

const ROTULO_DA_TELA = {
  equipe: "Equipe",
  distribuicao: "Distribuição",
} as const;

export function IrmasDaEquipe({
  atual,
  esconder = [],
  className,
}: {
  atual: TelaDaEquipe;
  /** As irmãs que esta pessoa não pode abrir (a rota de lá a mandaria para o 403). */
  esconder?: readonly TelaDaEquipe[];
  className?: string;
}) {
  const t = useT();
  const telas = TELAS.filter((tela) => tela.id === atual || !esconder.includes(tela.id));
  if (telas.length < 2) return null;
  return (
    <nav
      aria-label={t("Equipe e distribuição")}
      data-telas-irmas="equipe"
      className={cn(
        trilhoSegmentado,
        "shrink-0 self-start max-md:flex max-md:self-stretch",
        className,
      )}
    >
      {telas.map((tela) => (
        <Link
          key={tela.id}
          href={tela.href}
          aria-current={tela.id === atual ? "page" : undefined}
          className={cn(opcaoSegmentada(tela.id === atual), "max-md:flex-1 max-md:justify-center")}
        >
          {t(ROTULO_DA_TELA[tela.id])}
        </Link>
      ))}
    </nav>
  );
}
