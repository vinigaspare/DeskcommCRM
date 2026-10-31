"use client";

/**
 * NAUTILUS: o resumo em cima do quadro do funil (Etapa 7). Contas sobre os
 * negócios que o quadro já carregou (`lib/nautilus/funil.ts`): acúmulo na
 * primeira etapa, sem valor e parados. Só aparece com a interface nova.
 */
import { useMemo } from "react";

import { useT } from "@/hooks/i18n/useT";
import type { Stage } from "@/lib/kanban/types";
import { DIAS_PARA_PARADO } from "@/lib/nautilus/inicio";
import { resumoDoFunil } from "@/lib/nautilus/funil";
import type { Lead } from "@/lib/types/leads";
import { ChartLineUp, Warning } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export function ResumoDoFunil({ stages, leads }: { stages: Stage[]; leads: Lead[] }) {
  const t = useT();
  const r = useMemo(() => resumoDoFunil(leads, stages, new Date()), [leads, stages]);
  if (r.abertos === 0) return null;
  const frases: string[] = [];
  if (r.acumuloNaPrimeira) {
    frases.push(
      t("{n} de {total} negócios abertos ainda estão em \"{etapa}\".")
        .replace("{n}", String(r.acumuloNaPrimeira.total))
        .replace("{total}", String(r.abertos))
        .replace("{etapa}", r.acumuloNaPrimeira.etapa),
    );
  }
  if (r.semValor > 0) frases.push(t("{n} sem valor definido.").replace("{n}", String(r.semValor)));
  frases.push(
    r.parados > 0
      ? t("{n} parados há mais de {dias} dias.").replace("{n}", String(r.parados)).replace("{dias}", String(DIAS_PARA_PARADO))
      : t("Nenhum parado há mais de {dias} dias.").replace("{dias}", String(DIAS_PARA_PARADO)),
  );
  const atencao = r.parados > 0;
  const Icone = atencao ? Warning : ChartLineUp;
  return (
    <div
      role="status"
      data-testid="resumo-do-funil"
      className={cn(
        "flex items-start gap-2 rounded-lg px-3 py-2 text-sm",
        atencao ? "bg-warning-bg text-warning-fg" : "bg-surface-elevated text-text",
      )}
    >
      <Icone size={18} aria-hidden className="mt-0.5 shrink-0" />
      <p>{frases.join(" ")}</p>
    </div>
  );
}
