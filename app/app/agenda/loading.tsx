import { ALTURA_DA_AREA_DA_GRADE } from "@/components/agenda/alturas";
import { AgendaCarregando } from "@/components/agenda/estados";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * O esqueleto tem a FORMA da tela: a faixa de números, a faixa de navegação, a
 * grade com a faixa de horas e a coluna da direita. Cada bloco guarda a altura
 * do que vai chegar, para a tela não pular quando o dado entra (a casca já dá o
 * respiro em volta e escreve o título).
 */
export default function AgendaLoading() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Card key={i} className={cn("p-4 sm:p-5", i === 2 && "max-lg:col-span-2")}>
            <Skeleton className="h-5 w-24 bg-neutral-400" />
            <div className="mt-2 flex h-8 items-center">
              <Skeleton className="h-7 w-10 bg-neutral-400" />
            </div>
          </Card>
        ))}
      </div>
      <div className="flex h-11 items-center gap-2 lg:h-9">
        <Skeleton className="h-11 w-11 rounded-full bg-neutral-400 lg:h-9 lg:w-9" />
        <Skeleton className="h-11 w-44 rounded-full bg-neutral-400 lg:h-9" />
        <Skeleton className="h-11 w-11 rounded-full bg-neutral-400 lg:h-9 lg:w-9" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className={cn("flex min-h-0 flex-col", ALTURA_DA_AREA_DA_GRADE)}>
          <AgendaCarregando />
        </div>
        {/* A coluna da direita só fica ao lado no computador; no celular ela vem
            abaixo da grade e não empurra nada ao chegar. */}
        <div className={cn("hidden min-h-0 flex-col gap-4 lg:flex", ALTURA_DA_AREA_DA_GRADE)}>
          <Card className="h-40 shrink-0 p-5">
            <Skeleton className="h-5 w-24 bg-neutral-400" />
            <Skeleton className="mt-4 h-4 w-40 bg-neutral-400" />
            <Skeleton className="mt-2 h-4 w-32 bg-neutral-400" />
          </Card>
          <Card className="min-h-0 flex-1 p-5">
            <Skeleton className="h-9 w-full rounded-full bg-neutral-400" />
            <Skeleton className="mt-4 h-12 w-full bg-neutral-400" />
            <Skeleton className="mt-2 h-12 w-full bg-neutral-400" />
          </Card>
        </div>
      </div>
    </div>
  );
}
