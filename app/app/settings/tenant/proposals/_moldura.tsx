"use client";

/**
 * A moldura de Propostas (base E): "Propostas" e "Modelos de proposta" são duas
 * telas do mesmo assunto, e a fileira de links no alto troca entre elas. Cada
 * rota continua existindo; aqui só mora o desenho que as duas repetem.
 *
 * O título visível é da casca (a aba da tela). O `<h2>` daqui fica só para
 * leitor de tela, com o nome que a tela tinha.
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

export type TelaDePropostas = "propostas" | "modelos";

const ROTA_DA_TELA = {
  propostas: "/app/settings/tenant/proposals",
  modelos: "/app/settings/tenant/proposals/modelos",
} as const;
const ROTULO_DA_TELA = {
  propostas: "Propostas",
  modelos: "Modelos de proposta",
} as const;

export function MolduraDePropostas({
  atual,
  mostrarModelos = true,
  largura = "leitura",
  children,
}: {
  atual: TelaDePropostas;
  /**
   * Com as propostas desligadas a rota dos modelos responde 404: a fileira só
   * mostra a irmã que a pessoa pode abrir.
   */
  mostrarModelos?: boolean;
  /** `leitura` para formulário e lista; `larga` para o editor com a coluna de campos. */
  largura?: "leitura" | "larga";
  children: ReactNode;
}) {
  const t = useT();
  const telas = (["propostas", "modelos"] as const).filter(
    (tela) => tela !== "modelos" || mostrarModelos,
  );
  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col gap-4",
        largura === "larga" ? "max-w-5xl" : "max-w-3xl",
      )}
    >
      <h2 className="sr-only">{t(ROTULO_DA_TELA[atual])}</h2>
      <nav aria-label={t("Telas de propostas")} className={cn(trilhoSegmentado, "self-start")}>
        {telas.map((tela) => (
          <Link
            key={tela}
            href={ROTA_DA_TELA[tela]}
            aria-current={tela === atual ? "page" : undefined}
            className={opcaoSegmentada(tela === atual)}
          >
            {t(ROTULO_DA_TELA[tela])}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
