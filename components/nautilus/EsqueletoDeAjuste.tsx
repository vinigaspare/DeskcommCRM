"use client";

/**
 * NAUTILUS: o esqueleto das telas de Configurações (passo 1.3 do pós-virada).
 *
 * Um molde só para as 32 telas de `app/app/settings`. Cada tela diz a forma do
 * que vai aparecer (formulário, lista, cartões, painel) no `loading.tsx` da
 * pasta dela, e o esqueleto ocupa a mesma altura: título, explicação e os
 * blocos. Sem ele, a tela caía no esqueleto genérico de `/app` (um título e
 * dois blocos), e tudo pulava quando o conteúdo chegava.
 *
 * O cabeçalho repete as medidas do cabeçalho comum das telas de ajuste
 * (`p-6`, `gap-6`, título `text-2xl`, explicação `text-sm` em até duas linhas).
 * `semCabecalho` serve ao carregamento DENTRO da tela, quando o cabeçalho já
 * está desenhado e só o conteúdo espera os dados.
 */
import { usePathname } from "next/navigation";

import { useT } from "@/hooks/i18n/useT";
import { Skeleton } from "@/components/ui/skeleton";
import { FORMA_DO_AJUSTE, FORMA_PADRAO_DO_AJUSTE, formaDaRota } from "@/lib/nautilus/esqueletos-de-ajuste";
import { cn } from "@/lib/utils";

export type BlocoDoEsqueleto =
  /** Cartão com campos (rótulo + caixa) e botão de salvar. */
  | { tipo: "formulario"; campos?: number }
  /** Linhas de uma lista ou tabela. */
  | { tipo: "lista"; linhas?: number }
  /** Grade de cartões pequenos (canais, recursos, grupos do índice). */
  | { tipo: "cartoes"; quantos?: number }
  /** Bloco de altura fixa (prévia, gráfico, editor). */
  | { tipo: "painel"; altura?: number };

/**
 * O esqueleto do `loading.tsx` de cada pasta de Configurações. A forma vem do
 * endereço de destino; `rota` (a da pasta) só vale se o endereço não for
 * reconhecido.
 */
export function EsqueletoDaTelaDeAjuste({ rota }: { rota: string }) {
  const endereco = usePathname();
  return <EsqueletoDeAjuste blocos={formaDaRota(endereco) ?? FORMA_DO_AJUSTE[rota] ?? FORMA_PADRAO_DO_AJUSTE} />;
}

export function EsqueletoDeAjuste({
  blocos = [{ tipo: "formulario" }],
  semCabecalho = false,
  className,
}: {
  blocos?: BlocoDoEsqueleto[];
  semCabecalho?: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <div
      role="status"
      aria-busy="true"
      data-esqueleto-de-ajuste=""
      className={cn("flex flex-col gap-6", !semCabecalho && "h-full overflow-hidden p-6", className)}
    >
      <span className="sr-only">{t("Carregando…")}</span>
      {semCabecalho ? null : (
        <div aria-hidden className="flex flex-col gap-2">
          <Skeleton className="h-8 w-56 max-w-full" />
          <Skeleton className="h-4 w-full max-w-2xl" />
          <Skeleton className="h-4 w-2/3 max-w-xl" />
        </div>
      )}
      {blocos.map((bloco, i) => (
        <Bloco key={i} bloco={bloco} />
      ))}
    </div>
  );
}

function Bloco({ bloco }: { bloco: BlocoDoEsqueleto }) {
  if (bloco.tipo === "formulario") {
    return (
      <div aria-hidden className="flex flex-col gap-4 rounded-lg border border-border p-6">
        <Skeleton className="h-5 w-40" />
        {Array.from({ length: bloco.campos ?? 3 }).map((_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-10 w-full" />
          </div>
        ))}
        <Skeleton className="h-9 w-28 self-end" />
      </div>
    );
  }
  if (bloco.tipo === "lista") {
    return (
      <div aria-hidden className="flex flex-col gap-2">
        {Array.from({ length: bloco.linhas ?? 5 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }
  if (bloco.tipo === "cartoes") {
    return (
      <div aria-hidden className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: bloco.quantos ?? 6 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full" />
        ))}
      </div>
    );
  }
  return <Skeleton aria-hidden className="w-full" style={{ height: bloco.altura ?? 240 }} />;
}
