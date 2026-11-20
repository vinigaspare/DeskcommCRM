import { Skeleton } from "@/components/ui/skeleton";

/**
 * O esqueleto da lista de Contatos: a busca em pílula, a linha de filtros e a
 * tabela, nas alturas do que chega, para a tela não pular.
 */
export default function ContactsLoading() {
  return (
    <div className="space-y-4" aria-busy>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <Skeleton className="h-11 w-full rounded-full lg:h-9 lg:w-80" />
        <Skeleton className="h-11 w-full max-w-md rounded-full lg:h-8" />
      </div>
      <div className="space-y-2 rounded-xl bg-surface p-3 shadow-sm max-md:bg-transparent max-md:p-1 max-md:shadow-none">
        <Skeleton className="h-10 w-full rounded-full max-md:hidden" />
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-[60px] w-full rounded-xl max-md:h-[132px]" />
        ))}
      </div>
    </div>
  );
}
