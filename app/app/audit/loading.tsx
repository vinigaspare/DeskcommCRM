import { Skeleton } from "@/components/ui/skeleton";

/**
 * O esqueleto ocupa o lugar do que vai chegar: a fileira, os quatro filtros e
 * a lista. Sem respiro por fora, que a casca já dá.
 */
export default function AuditLoading() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4" aria-busy>
      <Skeleton className="h-[52px] w-56 rounded-full lg:h-11" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={i < 2 ? "col-span-2 space-y-1 md:col-span-1" : "space-y-1"}>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-11 w-full rounded-full lg:h-10" />
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl bg-surface shadow-sm">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-10 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-2/5" />
              <Skeleton className="h-3 w-3/5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
