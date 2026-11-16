/**
 * As classes do controle segmentado (base E, DESIGN.md 9), num arquivo SEM
 * `"use client"`.
 *
 * Mora separado de `controle-segmentado.tsx` porque página de servidor também
 * desenha o controle com links (o período do Início): valor importado de módulo
 * de cliente vira referência no servidor, e chamar `opcaoSegmentada()` ali
 * quebraria a renderização (`tests/unit/servidor-nao-importa-valor-de-modulo-cliente.test.ts`).
 */
import { cn } from "@/lib/utils";

/** O trilho: pílula de vidro cinza que rola para o lado quando as opções não cabem. */
export const trilhoSegmentado =
  "ds-trilho inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 [scrollbar-width:none]";

/** Uma opção. `ativo` é a opção escolhida (ou a página aberta). */
export function opcaoSegmentada(ativo: boolean): string {
  return cn(
    "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm lg:min-h-9",
    "transition-[background-color,color,box-shadow,scale] duration-fast ease-out active:scale-[0.98]",
    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    ativo
      ? "bg-surface font-semibold text-foreground shadow-xs"
      : "font-medium text-muted-foreground hover:text-foreground",
  );
}
