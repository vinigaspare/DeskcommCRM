"use client";

/**
 * A moldura de Propostas (base E): "Propostas" e "Modelos de proposta" são duas
 * telas do mesmo assunto, na seção Empresa de Ajustes.
 *
 * A fileira de links que trocava entre as duas saiu na revisão visual de
 * 18/11/2026: o cabeçalho de Ajustes já mostra a seção e a trilha
 * "Empresa › Modelos de proposta", e as duas telas estão juntas na seção
 * Empresa do índice. Dois seletores empilhados era o que o desenho não tinha.
 *
 * O título visível é da casca. O `<h2>` daqui fica só para leitor de tela, com o
 * nome que a tela tinha.
 */
import type { ReactNode } from "react";

import { useT } from "@/hooks/i18n/useT";

export type TelaDePropostas = "propostas" | "modelos";

const ROTULO_DA_TELA = {
  propostas: "Propostas",
  modelos: "Modelos de proposta",
} as const;

export function MolduraDePropostas({ atual, children }: { atual: TelaDePropostas; children: ReactNode }) {
  const t = useT();
  return (
    <div className="flex w-full flex-col gap-4">
      <h2 className="sr-only">{t(ROTULO_DA_TELA[atual])}</h2>
      {children}
    </div>
  );
}
