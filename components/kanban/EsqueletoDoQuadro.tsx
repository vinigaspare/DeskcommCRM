import { Skeleton } from "@/components/ui/skeleton";

/**
 * O esqueleto do quadro: colunas com a mesma largura, o mesmo canto e o mesmo
 * cabeçalho das de verdade, ocupando a altura toda. Quando os negócios chegam,
 * nada muda de lugar. A página do funil usa o mesmo enquanto lê o quadro.
 */
export function EsqueletoDoQuadro() {
  return (
    <div
      className="flex min-h-0 flex-1 gap-3 overflow-hidden pb-4"
      aria-busy
      data-testid="esqueleto-do-quadro"
    >
      {[0, 1, 2, 3].map((c) => (
        <div
          key={c}
          className="flex w-[calc(100vw-2rem)] shrink-0 flex-col gap-2.5 rounded-xl bg-surface/55 p-2 sm:w-80"
        >
          <div className="flex flex-col gap-2 px-1 pt-2 pb-1">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-20" />
          </div>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      ))}
    </div>
  );
}
