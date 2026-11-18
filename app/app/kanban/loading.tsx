import { EsqueletoDoQuadro } from "@/components/kanban/EsqueletoDoQuadro";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Base E: `/app/kanban` leva ao quadro do funil padrão, então o que se espera
 * aqui é o quadro. O esqueleto tem a faixa de cima (seletor e visões), a linha
 * dos filtros e as colunas, na altura que cada um vai ocupar. A página do
 * funil (`app/app/pipelines/[id]/loading.tsx`) usa o mesmo.
 */
export default function KanbanLoading() {
  return (
    <div
      className="flex h-[calc(100dvh-var(--faixas-de-cima,0px)-3.5rem-var(--abas-do-grupo,0px)-var(--space-6)-max(var(--space-6),var(--rodape-ocupado,0px)))] min-h-[27rem] flex-col gap-3"
      aria-busy
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Skeleton className="h-11 w-full rounded-full sm:w-48 lg:h-9" />
        <Skeleton className="h-[52px] w-64 rounded-full lg:h-11" />
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:hidden">
        <Skeleton className="h-11 w-64 rounded-full lg:h-8" />
        <Skeleton className="h-11 w-36 rounded-full lg:h-8" />
        <Skeleton className="h-11 w-28 rounded-full lg:h-8" />
        <Skeleton className="h-11 w-28 rounded-full lg:h-8" />
      </div>
      <EsqueletoDoQuadro />
    </div>
  );
}
