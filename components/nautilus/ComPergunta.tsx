"use client";

/**
 * NAUTILUS: a pergunta que um painel de Resultados responde (Etapa 10).
 *
 * Na interface nova cada gráfico abre com a pergunta do dono ("Por que os
 * negócios estão sendo perdidos?"); o nome técnico do painel continua dentro
 * dele, como rótulo. Sem a chave, devolve o painel como sempre.
 */
import type { ReactNode } from "react";

import { useInterfaceNova } from "@/components/nautilus/menu-novo-base";

export function ComPergunta({ pergunta, children }: { pergunta: string; children: ReactNode }) {
  const interfaceNova = useInterfaceNova();
  if (!interfaceNova) return <>{children}</>;
  return (
    <section className="space-y-2" data-pergunta-do-painel="">
      <h2 className="text-lg font-semibold tracking-tight">{pergunta}</h2>
      {children}
    </section>
  );
}
