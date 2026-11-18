"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";
import type { FollowupFlowDetailRow } from "@/hooks/followup/useFollowupFlow";

/**
 * @xyflow/react is a large dependency — this is the ONLY route that loads it.
 * `ssr:false` + dynamic import keeps it out of the main bundle entirely; see
 * the bundle delta note in the task report.
 */
const FlowCanvas = dynamic(() => import("./FlowCanvas").then((m) => m.FlowCanvas), {
  ssr: false,
  loading: () => (
    // Mesma arrumação da tela pronta (barra de cima e quadro), para nada pular
    // quando o construtor chega.
    <div className="flex h-full w-full flex-col gap-3">
      <Skeleton className="h-[60px] w-full shrink-0 rounded-xl" />
      <Skeleton className="w-full flex-1 rounded-xl" />
    </div>
  ),
});

interface Props {
  flowId: string;
  initialData: FollowupFlowDetailRow;
}

export function FlowBuilder({ flowId, initialData }: Props) {
  return (
    // Tela de janela inteira: a altura desconta as faixas de cima, o cabeçalho
    // da casca com as abas da área e o que o rodapé ocupa no celular, como o
    // quadro do funil (`app/app/pipelines/[id]/_client.tsx`).
    <div
      className="flex h-[calc(100dvh-var(--faixas-de-cima,0px)-3.5rem-var(--abas-do-grupo,0px)-var(--space-6)-max(var(--space-6),var(--rodape-ocupado,0px)))] min-h-[28rem] flex-col"
      data-testid="flow-builder-shell"
    >
      <FlowCanvas flowId={flowId} initialData={initialData} />
    </div>
  );
}
