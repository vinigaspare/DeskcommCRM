"use client";

/**
 * NAUTILUS: A CASCA DA INTERFACE NOVA (Etapa 4, direção A "clara e arejada").
 *
 * Três peças, todas alimentadas por `montarMenuNovo` (lib/nautilus/menu-novo.ts):
 * - `TrilhoNovo`: o menu estreito da esquerda, ícone com nome, no desktop.
 * - `AbasDoGrupo`: as telas do grupo aberto, em abas no alto da página.
 * - `BarraInferiorNova`: a barra do celular, quatro grupos e "Mais".
 * A gaveta ("Mais" e o botão de menu do topo) usa `MenuNovoNaGaveta`, em
 * `menu-novo-base.tsx`.
 *
 * Só aparece com a chave `interface_nova` ligada (`useInterfaceNova`). O que
 * cada papel vê continua vindo de `destinosDaInterface`, a mesma régua do menu
 * de hoje.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import { ContadorDoChat } from "@/components/chat-da-equipe/ContadorDoChat";
import { BARRA_INFERIOR } from "@/components/shell/BarraInferior";
import { ContadorDaFila } from "@/components/shell/ContadorDaFila";
import { ContadorDeCasos } from "@/components/shell/ContadorDeCasos";
import { GavetaDeNavegacao } from "@/components/shell/MobileSidebar";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { usePrefetchPorIntencao } from "@/hooks/navigation/prefetchPorIntencao";
import {
  GRUPOS_NA_BARRA_DO_CELULAR,
  GRUPOS_NO_TRILHO,
  abaDaPagina,
  abasVisiveis,
  grupoDaPagina,
  type GrupoNovo,
} from "@/lib/nautilus/menu-novo";
import type { NavDestination } from "@/lib/navigation/registry";
import { usePecaDoRodape } from "@/lib/ui/rodape-ocupado";
import { cn } from "@/lib/utils";

import { ICONE_DO_GRUPO, useMenuNovo } from "./menu-novo-base";

export { MenuNovoNaGaveta, ProvedorDaInterfaceNova, useInterfaceNova } from "./menu-novo-base";

/** O contador do grupo, no mesmo componente que o menu de hoje usa. */
function ContadorDoGrupo({ grupo }: { grupo: GrupoNovo }) {
  const tipos = new Set(grupo.itens.map((d) => d.contador).filter(Boolean));
  if (tipos.has("fila")) return <ContadorDaFila compacto />;
  if (tipos.has("casos")) return <ContadorDeCasos compacto />;
  if (tipos.has("equipe")) return <ContadorDoChat compacto />;
  return null;
}

function ItemDoTrilho({ grupo, ativo }: { grupo: GrupoNovo; ativo: boolean }) {
  const t = useT();
  const intencao = usePrefetchPorIntencao();
  const Icone = ICONE_DO_GRUPO[grupo.id];
  return (
    <Link
      href={grupo.href}
      {...intencao(grupo.href)}
      aria-current={ativo ? "page" : undefined}
      className={cn(
        "relative flex w-16 flex-col items-center gap-1 rounded-lg px-1 pb-1.5 pt-2 text-[11px] leading-tight",
        "transition-[color,background-color] duration-fast focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        ativo ? "bg-accent-soft font-bold text-accent dark:text-foreground" : "text-muted-foreground hover:bg-surface-elevated hover:text-foreground",
      )}
    >
      <Icone size={22} aria-hidden />
      <span className="w-full truncate text-center">{t(grupo.label)}</span>
      <ContadorDoGrupo grupo={grupo} />
    </Link>
  );
}

function iniciais(nome: string | undefined): string {
  const partes = (nome ?? "").replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "N";
}

export function TrilhoNovo() {
  const t = useT();
  const pathname = usePathname();
  const { activeOrg } = useAuth();
  const menu = useMenuNovo();
  const aqui = grupoDaPagina(pathname, menu);
  const doTrilho = GRUPOS_NO_TRILHO.map((id) => menu.find((g) => g.id === id)).filter((g): g is GrupoNovo => !!g);
  const ajustes = menu.find((g) => g.id === "ajustes");
  return (
    <nav
      aria-label={t("Menu principal")}
      className="sticky top-[var(--faixas-de-cima,0px)] flex h-[calc(100dvh-var(--faixas-de-cima,0px))] w-[76px] shrink-0 flex-col items-center gap-1 border-r border-border bg-surface py-3"
    >
      <div
        className="mb-2 grid h-10 w-10 place-items-center rounded-lg bg-accent text-sm font-bold text-accent-foreground"
        title={activeOrg?.name}
        aria-hidden
      >
        {iniciais(activeOrg?.name)}
      </div>
      {doTrilho.map((g) => (
        <ItemDoTrilho key={g.id} grupo={g} ativo={aqui?.id === g.id} />
      ))}
      <div className="mt-auto" />
      {ajustes ? <ItemDoTrilho grupo={{ ...ajustes, href: ajustes.hub?.href ?? ajustes.href }} ativo={aqui?.id === "ajustes"} /> : null}
    </nav>
  );
}

/** As telas do grupo aberto. Some quando o grupo tem uma tela só e nenhum hub. */
export function AbasDoGrupo() {
  const t = useT();
  const pathname = usePathname();
  const intencao = usePrefetchPorIntencao();
  const menu = useMenuNovo();
  const grupo = grupoDaPagina(pathname, menu);
  if (!grupo || (grupo.itens.length < 2 && !grupo.hub)) return null;
  const aba = abaDaPagina(pathname, grupo);
  const abas = abasVisiveis(grupo, aba);
  const noHub = grupo.hub ? pathname === grupo.hub.href : false;
  const link = (href: string, rotulo: string, ativo: boolean) => (
    <Link
      key={href}
      href={href}
      {...intencao(href)}
      aria-current={ativo ? "page" : undefined}
      className={cn(
        "flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm",
        "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        ativo ? "border-accent font-bold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {rotulo}
    </Link>
  );
  return (
    <nav aria-label={`${t("Telas de")} ${t(grupo.label)}`} className="border-b border-border bg-surface">
      <div className="flex items-stretch gap-1 overflow-x-auto px-2 sm:px-4">
        {abas.map((d: NavDestination) => link(d.href, t(d.label), aba === d.href))}
        {grupo.hub ? link(grupo.hub.href, t(grupo.hub.label), noHub) : null}
      </div>
    </nav>
  );
}

/** A barra do celular: quatro grupos e a gaveta "Mais" com o menu inteiro. */
export function BarraInferiorNova() {
  const t = useT();
  const pathname = usePathname();
  const intencao = usePrefetchPorIntencao();
  const ancora = usePecaDoRodape(BARRA_INFERIOR);
  const menu = useMenuNovo();
  const aqui = grupoDaPagina(pathname, menu);
  const abas = GRUPOS_NA_BARRA_DO_CELULAR.map((id) => menu.find((g) => g.id === id)).filter((g): g is GrupoNovo => !!g);
  if (abas.length === 0) return null;
  return (
    <nav
      ref={ancora}
      aria-label={t("Navegação rápida")}
      data-barra-inferior
      style={{ bottom: BARRA_INFERIOR.distancia }}
      className="fixed inset-x-0 z-40 border-t border-border bg-surface pb-[env(safe-area-inset-bottom,0px)] md:hidden"
    >
      <ul className="flex items-stretch justify-around py-1">
        {abas.map((g) => {
          const Icone = ICONE_DO_GRUPO[g.id];
          const ativo = aqui?.id === g.id;
          return (
            <li key={g.id} className="flex min-w-0 flex-1">
              <Link
                href={g.href}
                {...intencao(g.href)}
                aria-current={ativo ? "page" : undefined}
                className={cn(
                  "relative mx-0.5 flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1",
                  ativo ? "bg-accent-soft font-bold text-accent dark:text-foreground" : "text-muted-foreground",
                )}
              >
                <Icone size={22} aria-hidden />
                <span className="w-full truncate text-center text-[11px] leading-tight">{t(g.label)}</span>
                <ContadorDoGrupo grupo={g} />
              </Link>
            </li>
          );
        })}
        <li className="flex min-w-0 flex-1">
          <GavetaDeNavegacao comoAba />
        </li>
      </ul>
    </nav>
  );
}

