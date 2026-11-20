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

/**
 * O trilho: pílula de vidro que rola para o lado quando as opções não cabem.
 * Sobre o fundo da página é vidro branco com sombra curta, como no desenho;
 * dentro de cartão vira cinza, porque branco sobre branco some (ver `ds-trilho`
 * em `app/interface-nova.css`).
 */
export const trilhoSegmentado =
  "ds-trilho inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 [scrollbar-width:none] lg:p-0.5";

/** Uma opção. `ativo` é a opção escolhida (ou a página aberta). */
export function opcaoSegmentada(ativo: boolean): string {
  return cn(
    "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[15px] lg:min-h-[30px] lg:px-3 lg:text-[14px]",
    "transition-[background-color,color,box-shadow,scale] duration-fast ease-out active:scale-[0.98]",
    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    // Desenho da base E: a opção ativa em azul sobre pílula levemente azulada,
    // as outras em preto. O 700 é o grau de texto da régua (6,4:1 sobre o 50).
    ativo
      ? "bg-accent-50 font-semibold text-accent-700 shadow-xs"
      : "font-normal text-foreground hover:bg-surface-elevated/70",
  );
}
