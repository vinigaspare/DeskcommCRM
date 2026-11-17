/**
 * Esqueleto de Resultado por campanha (base E). Ocupa a altura do que vai
 * chegar: a fileira das telas e os filtros, os quatro cartões de número, o
 * título da lista e as linhas. Sem título de tela: ele é da casca.
 */
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-4"
    >
      <div className="flex min-w-0 flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
        <Skeleton className="h-[52px] w-full rounded-full md:w-64 lg:h-11" />
        <Skeleton className="h-[52px] w-56 max-w-full rounded-full lg:h-11" />
        <Skeleton className="h-[52px] w-80 max-w-full rounded-full lg:h-11" />
        <Skeleton className="h-[52px] w-64 max-w-full rounded-full lg:h-11" />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl sm:h-[112px]" />
        ))}
      </div>
      <Skeleton className="h-6 w-56 max-w-full" />
      <div className="grid gap-3 md:grid-cols-2 xl:hidden">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[232px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="hidden h-[420px] rounded-xl xl:block" />
    </div>
  );
}
