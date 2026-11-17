import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * O esqueleto tem a FORMA do Painel do gestor: a faixa da meta, os oito
 * números, a equipe e os dois cartões lado a lado. Cada bloco guarda a altura
 * do que vai chegar, para a tela não pular quando o dado entra (a casca já dá
 * o respiro em volta e escreve o título).
 */
export default function PainelDoGestorLoading() {
  return (
    <div className="mx-auto flex w-full max-w-[1400px] min-w-0 flex-col gap-4" aria-busy>
      {/* Abaixo de `lg` o período fica no conteúdo; acima, vai ao cabeçalho da casca. */}
      <Skeleton className="h-[52px] w-full rounded-full bg-neutral-400 lg:hidden" />
      <Card className="flex min-h-[132px] flex-col justify-center gap-3 px-4 py-4 sm:px-5 md:min-h-[92px]">
        <Skeleton className="h-5 w-40 bg-neutral-400" />
        <Skeleton className="h-2.5 w-full rounded-full bg-neutral-400" />
      </Card>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Card key={i} className="min-h-[148px] p-4 sm:p-5">
            <Skeleton className="h-5 w-24 bg-neutral-400" />
            <Skeleton className="mt-3 h-10 w-16 bg-neutral-400" />
            <Skeleton className="mt-3 h-3.5 w-28 max-w-full bg-neutral-400" />
          </Card>
        ))}
      </div>
      <Skeleton className="h-6 w-32 bg-neutral-400" />
      <Card className="flex flex-col gap-4 p-4 md:hidden">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex h-10 items-center gap-3">
            <Skeleton className="size-10 shrink-0 rounded-full bg-neutral-400" />
            <Skeleton className="h-4 w-2/5 bg-neutral-400" />
          </div>
        ))}
      </Card>
      <div className="grid grid-cols-2 gap-4 max-md:hidden xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="h-[212px] p-5">
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 shrink-0 rounded-full bg-neutral-400" />
              <Skeleton className="h-5 w-24 bg-neutral-400" />
            </div>
            <Skeleton className="mt-5 h-8 w-3/4 bg-neutral-400" />
            <Skeleton className="mt-5 h-8 w-3/4 bg-neutral-400" />
          </Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <Card key={i} className="h-72 p-5">
            <Skeleton className="h-5 w-40 bg-neutral-400" />
            <Skeleton className="mt-5 h-4 w-full bg-neutral-400" />
            <Skeleton className="mt-3 h-4 w-5/6 bg-neutral-400" />
            <Skeleton className="mt-3 h-4 w-2/3 bg-neutral-400" />
          </Card>
        ))}
      </div>
    </div>
  );
}
