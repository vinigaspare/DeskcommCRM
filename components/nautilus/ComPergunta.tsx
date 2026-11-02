"use client";

/**
 * NAUTILUS: a pergunta que um painel de Resultados responde (Etapa 10).
 *
 * Cada gráfico abre com a pergunta do dono ("Por que os negócios estão sendo
 * perdidos?"); o nome técnico do painel continua dentro dele, como rótulo.
 */
import type { ReactNode } from "react";

export function ComPergunta({ pergunta, children }: { pergunta: string; children: ReactNode }) {
  return (
    <section className="space-y-2" data-pergunta-do-painel="">
      <h2 className="text-lg font-semibold tracking-tight">{pergunta}</h2>
      {children}
    </section>
  );
}
