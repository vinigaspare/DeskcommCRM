"use client";

/**
 * A moldura do cadastro de empresas (base E): Empresas, Pessoas e Importações
 * são três rotas do mesmo módulo, e o controle segmentado no topo do conteúdo
 * troca entre elas com links. Cada rota continua existindo e sendo destino do
 * catálogo; aqui só mora o desenho que as três repetem.
 *
 * O título da tela ("Clientes") e o botão principal são da casca: cada tela põe
 * o seu botão com `NoCabecalho`.
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { useT } from "@/hooks/i18n/useT";
import { MagnifyingGlass } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export type TelaDoCadastro = "empresas" | "pessoas" | "importacoes";

const TELAS: readonly { id: TelaDoCadastro; href: string }[] = [
  { id: "empresas", href: "/app/companies" },
  { id: "pessoas", href: "/app/people" },
  { id: "importacoes", href: "/app/imports" },
];
const ROTULO_DA_TELA = {
  empresas: "Empresas",
  pessoas: "Pessoas",
  importacoes: "Importações",
} as const;

/** O selo de situação: verde para o que está ativo ou concluído, vermelho para falha. */
export type TomDoSelo = "neutral" | "success" | "warning" | "error" | "info";

export function MolduraDoCadastro({
  atual,
  busca,
  children,
}: {
  atual: TelaDoCadastro;
  /** O campo de busca da tela, ao lado do controle. Importações não tem. */
  busca?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <nav aria-label={t("Cadastro de empresas")} className={cn(trilhoSegmentado, "shrink-0")}>
          {TELAS.map((tela) => (
            <Link
              key={tela.id}
              href={tela.href}
              aria-current={tela.id === atual ? "page" : undefined}
              className={cn(
                opcaoSegmentada(tela.id === atual),
                "max-md:flex-1 max-md:justify-center",
              )}
            >
              {t(ROTULO_DA_TELA[tela.id])}
            </Link>
          ))}
        </nav>
        {busca ? <div className="min-w-0 flex-1">{busca}</div> : null}
      </div>
      {children}
    </div>
  );
}

/** O campo de busca em pílula, com a lupa dentro. */
export function BuscaDoCadastro({
  valor,
  aoMudar,
  rotulo,
}: {
  valor: string;
  aoMudar: (valor: string) => void;
  /** Vale como texto de exemplo e como nome acessível. Já traduzido. */
  rotulo: string;
}) {
  return (
    <label className="relative block">
      <MagnifyingGlass
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <input
        type="search"
        aria-label={rotulo}
        placeholder={rotulo}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        autoComplete="new-password"
        className={cn(
          "h-11 w-full rounded-full bg-surface pr-4 pl-10 text-sm shadow-sm lg:h-9",
          "placeholder:text-muted-foreground",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
        )}
      />
    </label>
  );
}

/** Quadrado com as iniciais da empresa, como no desenho. */
export function IniciaisDaEmpresa({ nome, className }: { nome: string; className?: string }) {
  const palavras = nome.trim().split(/\s+/).filter(Boolean);
  const iniciais =
    palavras.length === 0
      ? "?"
      : palavras.length === 1
        ? palavras[0]!.slice(0, 2)
        : `${palavras[0]![0]}${palavras[1]![0]}`;
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-sm font-semibold text-accent-700 uppercase",
        className,
      )}
    >
      {iniciais}
    </span>
  );
}

/** Linhas de esqueleto no formato da lista: ocupam a altura do que vai chegar. */
export function EsqueletoDeLinhas({
  linhas = 5,
  redondo = false,
}: {
  linhas?: number;
  redondo?: boolean;
}) {
  return (
    <ul
      aria-busy
      className="flex flex-col gap-2 lg:gap-0 lg:rounded-xl lg:bg-surface lg:p-2 lg:shadow-sm"
    >
      {Array.from({ length: linhas }, (_, i) => (
        <li
          key={i}
          className="flex min-h-[76px] items-center gap-3 rounded-xl bg-surface px-4 py-3 shadow-sm lg:bg-transparent lg:shadow-none"
        >
          <span
            className={cn("ds-esqueleto size-11 shrink-0", redondo ? "rounded-full" : "rounded-lg")}
          />
          <span className="flex-1 space-y-2">
            <span className="ds-esqueleto block h-3.5 w-2/5 rounded-full" />
            <span className="ds-esqueleto block h-3 w-3/5 rounded-full" />
          </span>
        </li>
      ))}
    </ul>
  );
}
