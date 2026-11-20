"use client";
import Link from "next/link";

import { useT } from "@/hooks/i18n/useT";
import { CaretLeft } from "@/lib/ui/icons";

/**
 * O caminho de volta para a lista (base E): fica acima do título nas telas de
 * um agente só, a de criar e a de editar.
 */
export function VoltarParaAgentes() {
  const t = useT();
  return (
    <Link
      href="/app/ai/agents"
      aria-label={t("Voltar para Agentes")}
      data-testid="voltar-para-agentes"
      className="-ml-1 inline-flex min-h-11 items-center gap-1 self-start rounded-full pr-3 pl-1 text-[15px] font-medium text-accent-700 transition-colors duration-fast hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-9 lg:text-sm"
    >
      <CaretLeft aria-hidden className="size-4" />
      {t("Agentes")}
    </Link>
  );
}
