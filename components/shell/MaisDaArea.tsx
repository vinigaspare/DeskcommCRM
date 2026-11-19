"use client";

/**
 * NAUTILUS, base E: o "Mais" de uma área (Clientes, IA, Resultados), como no
 * desenho aprovado (revisão visual de 18/11/2026, lote 3).
 *
 * - A busca "Procurar em Clientes" no topo filtra as telas do próprio "Mais",
 *   pelo nome e pela frase, sem rota nova.
 * - Cada tela tem o quadrado de ícone na cor dela (`lib/nautilus/mais-da-area.ts`).
 * - No computador o título da seção é o de cartão (negrito 700) e cada tela leva
 *   a frase que explica para que serve. Em Clientes as telas viram cartões em
 *   grade; em IA e Resultados, listas agrupadas em duas colunas que se empilham
 *   sem buraco (`columns`, e não grade em linhas).
 * - No celular toda seção é uma lista agrupada num cartão só, com o nome da seção
 *   em cinza e só o nome da tela em cada linha, como na lista do iPhone.
 *
 * O `NavHub` (servidor) entrega tudo pronto: textos já traduzidos e o ícone já
 * desenhado. Aqui só se filtra e se desenha.
 */
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import { filtrarNoMais } from "@/lib/nautilus/mais-da-area";
import { CaretRight, MagnifyingGlass } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface TelaDoMais {
  href: string;
  titulo: string;
  descricao: string;
  /** O quadrado de cor com o ícone, desenhado no servidor. */
  icone: ReactNode;
}

export interface SecaoDoMais {
  /** Id estável do título, para `aria-labelledby`. */
  id: string;
  titulo: string;
  itens: TelaDoMais[];
  /** Começa fechada (o "Avançado" da IA). Abre sozinha durante a busca. */
  recolhida?: boolean;
}

export function MaisDaArea({
  secoes,
  emCartoes = false,
  rotuloDaBusca,
  vazio,
}: {
  secoes: SecaoDoMais[];
  /** Clientes: as telas viram cartões em grade no computador. */
  emCartoes?: boolean;
  /** "Procurar em Clientes": é o texto de exemplo e o nome do campo. */
  rotuloDaBusca: string;
  /** A frase de quando a busca não acha tela nenhuma. */
  vazio: string;
}) {
  const [busca, setBusca] = useState("");
  const buscando = busca.trim() !== "";
  const visiveis = useMemo(() => filtrarNoMais(secoes, busca), [secoes, busca]);
  const Titulo = emCartoes ? "h3" : "span";

  const lista = (secao: SecaoDoMais) => (
    <ul
      className={cn(
        "overflow-hidden rounded-xl bg-surface shadow-sm",
        emCartoes &&
          "md:grid md:grid-cols-1 md:gap-4 md:overflow-visible md:rounded-none md:bg-transparent md:shadow-none lg:grid-cols-2 xl:grid-cols-3",
      )}
    >
      {secao.itens.map((item) => (
        <li
          key={item.href}
          className={cn("group/linha", emCartoes && "md:rounded-xl md:bg-surface md:shadow-sm")}
          data-tela-do-mais={item.href}
        >
          <Link
            href={item.href}
            // Sem pré-carga: a lista tem até 18 telas, e pedir todas ao abrir
            // o "Mais" pesaria mais que o clique que a pessoa vai dar.
            prefetch={false}
            className={cn(
              "flex min-h-14 w-full items-center gap-3 pl-4 text-left md:gap-4",
              "transition-colors duration-fast hover:bg-surface-elevated/60 active:bg-surface-elevated",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset",
              emCartoes && "md:h-full md:rounded-xl md:p-5",
            )}
          >
            <span className="flex shrink-0 items-center">{item.icone}</span>
            {/* O separador mora nesta caixa, então começa depois do ícone. */}
            <span
              className={cn(
                "flex min-w-0 flex-1 items-center gap-3 self-stretch border-b border-border py-2.5 pr-4 group-last/linha:border-b-0 md:py-4",
                emCartoes && "md:border-b-0 md:p-0",
              )}
            >
              <span className="min-w-0 flex-1">
                {/* No cartão o nome é o título dele (`h3`), como era antes da
                    base E: é por ele que as jornadas acham a porta. */}
                <Titulo
                  className={cn(
                    "block truncate text-[15px] leading-snug font-semibold text-foreground md:tracking-[-0.01em] lg:text-[15px]",
                    // No cartão o nome quebra a linha em vez de cortar.
                    emCartoes && "md:whitespace-normal",
                  )}
                >
                  {item.titulo}
                </Titulo>
                {/* No celular a linha leva só o nome, como no desenho. */}
                <span className="hidden text-[13px] leading-snug text-muted-foreground md:line-clamp-2">
                  {item.descricao}
                </span>
              </span>
              <CaretRight
                size={18}
                aria-hidden
                className={cn("shrink-0 text-neutral-400", emCartoes && "md:hidden")}
              />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );

  const tituloDaSecao =
    "px-1 text-[15px] text-muted-foreground md:px-0 md:text-[length:var(--tipo-titulo-de-cartao)] md:font-bold md:leading-[1.2] md:tracking-[-0.015em] md:text-foreground";

  return (
    <div className="flex flex-col gap-6" data-mais-da-area="">
      <div className="relative">
        <MagnifyingGlass
          size={18}
          className="pointer-events-none absolute top-1/2 left-4 z-[1] -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={rotuloDaBusca}
          aria-label={rotuloDaBusca}
          className="ds-vidro h-12 w-full rounded-full pr-4 pl-11 text-[16px] text-foreground [--vidro-sombra:var(--shadow-xs)] placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden md:text-[15px] lg:h-9 lg:pl-10 lg:text-sm"
        />
      </div>

      {visiveis.length === 0 ? (
        <p className="px-1 text-[15px] text-muted-foreground lg:text-sm" role="status">
          {vazio}
        </p>
      ) : (
        <div
          className={cn("flex flex-col gap-6", !emCartoes && "lg:block lg:columns-2 lg:gap-x-6")}
        >
          {visiveis.map((secao) =>
            secao.recolhida ? (
              <details
                key={secao.id}
                className="group break-inside-avoid space-y-3 lg:mb-6"
                open={buscando || undefined}
                data-secao-recolhida=""
              >
                <summary
                  className={cn(
                    "flex min-h-11 cursor-pointer list-none items-center gap-2",
                    tituloDaSecao,
                  )}
                >
                  <CaretRight
                    size={14}
                    className="transition-transform group-open:rotate-90"
                    aria-hidden
                  />
                  {secao.titulo}
                </summary>
                {lista(secao)}
              </details>
            ) : (
              <section
                key={secao.id}
                aria-labelledby={secao.id}
                className={cn("space-y-2 md:space-y-3", !emCartoes && "break-inside-avoid lg:mb-6")}
              >
                <h2 id={secao.id} className={tituloDaSecao}>
                  {secao.titulo}
                </h2>
                {lista(secao)}
              </section>
            ),
          )}
        </div>
      )}
    </div>
  );
}
