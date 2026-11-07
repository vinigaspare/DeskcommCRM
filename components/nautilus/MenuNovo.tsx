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
 * O que cada papel vê vem de `destinosDaInterface`, a mesma régua do menu
 * antigo.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import { ContadorDoChat } from "@/components/chat-da-equipe/ContadorDoChat";
import { ContadorDaFila } from "@/components/shell/ContadorDaFila";
import { ContadorDeCasos } from "@/components/shell/ContadorDeCasos";
import { GavetaDeNavegacao } from "@/components/shell/MobileSidebar";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { usePrefetchPorIntencao } from "@/hooks/navigation/prefetchPorIntencao";
import { useMarcaDaInstalacao } from "@/lib/branding/contexto";
import {
  GRUPOS_NA_BARRA_DO_CELULAR,
  GRUPOS_NO_TRILHO,
  abaDaPagina,
  abasVisiveis,
  grupoDaPagina,
  type GrupoNovo,
} from "@/lib/nautilus/menu-novo";
import type { NavDestination } from "@/lib/navigation/registry";
import { usePecaDoRodape, type PecaDoRodape } from "@/lib/ui/rodape-ocupado";
import { cn } from "@/lib/utils";

import { ICONE_DO_GRUPO, useMenuNovo } from "./menu-novo-base";

export { MenuNovoNaGaveta } from "./menu-novo-base";

/**
 * O que a barra OCUPA no rodapé, para a casca descontar (contrato em
 * `lib/ui/rodape-ocupado.tsx`, issue #1305).
 *
 * `distancia: 0` porque ela encosta na borda de baixo — é barra de abas, não
 * painel flutuante.
 *
 * ─── `altura: 0` é deliberado, e contraria o uso normal do contrato ─────────
 *
 * O contrato pede um PISO em `altura` — a conta do próprio CSS da peça, para a
 * reserva valer antes de o navegador medir a caixa. Para esta peça, piso é
 * defeito.
 *
 * Esta barra existe em toda largura e quem a esconde acima de `md` é CSS
 * (`md:hidden`), não condição de render. Então no laptop ela está no DOM com
 * `display: none` — e `ocupacaoDaPeca` é `distancia + max(altura, medida)`: com
 * `altura: 56`, o `<main>` do desktop perderia 56px de rodapé por uma barra que
 * não está na tela. O Inbox e o quadro do funil, que leem a mesma variável para
 * calcular a própria altura, encolheriam junto.
 *
 * Com zero, quem decide é só a medição: `getBoundingClientRect()` devolve altura
 * 0 para elemento `display: none`, e o hook grava esse zero — porque a peça saiu
 * de vista (ver `saiuDeVista` em `lib/ui/rodape-ocupado.tsx`, #3061) —, então no
 * desktop a reserva fica em 0 e nada encolhe; no celular ela passa a valer o que
 * a barra mede de verdade, incluindo a área segura do iOS, que nenhuma constante
 * aqui saberia prever. E vale nas DUAS direções: quem estreita e volta a alargar
 * a mesma janela (giro do celular, painel do navegador, modo responsivo) não
 * fica com a última medida presa.
 *
 * O custo é um quadro: na primeira pintura do celular a reserva ainda é 0, e o
 * `ResizeObserver` a corrige em seguida. Trocado por reservar espaço errado em
 * toda tela grande, é barato.
 */
export const BARRA_INFERIOR: PecaDoRodape = {
  dono: "components/nautilus/MenuNovo.tsx",
  distancia: 0,
  altura: 0,
};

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

/**
 * O logo da marca no alto do trilho: o da empresa, senão o da instalação, com a
 * arte do escuro quando houver. Sem logo nenhum, as iniciais do nome da marca
 * (o que a empresa escolheu em Marca, senão o nome dela).
 *
 * Mesma precedência da barra antiga (`||`: vazio é ausência de logo) e a mesma
 * proteção de contraste: sem arte própria para o escuro, o logo ganha fundo
 * claro no tema escuro. `<img>` e não `next/image` porque a URL vem de quem
 * hospeda e a imagem pré-buildada não conhece o domínio.
 */
export function MarcaNoTrilho() {
  const { activeOrg } = useAuth();
  const instalacao = useMarcaDaInstalacao();
  const nome = activeOrg?.marca?.nome ?? activeOrg?.name ?? instalacao.name;
  const logo = activeOrg?.marca?.logoUrl || instalacao.logoUrl;
  const logoEscuro =
    activeOrg?.marca?.logoDarkUrl !== undefined
      ? activeOrg.marca.logoDarkUrl
      : activeOrg?.marca?.logoUrl
        ? null
        : instalacao.logoDarkUrl;
  if (!logo && !logoEscuro) {
    return (
      <div
        className="mb-2 grid h-10 w-10 place-items-center rounded-lg bg-accent text-sm font-bold text-accent-foreground"
        title={nome}
        aria-hidden
      >
        {iniciais(nome)}
      </div>
    );
  }
  const classe = "h-10 w-auto max-w-[60px] object-contain";
  return (
    <div
      data-marca-no-trilho
      title={nome}
      className={cn("mb-2 grid min-h-10 place-items-center rounded-lg", !logoEscuro && "dark:bg-white dark:p-1 dark:shadow-sm")}
    >
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt={nome} className={cn(classe, logoEscuro && "dark:hidden")} />
      ) : null}
      {logoEscuro ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoEscuro} alt={nome} className={cn(classe, logo && "hidden dark:block")} />
      ) : null}
    </div>
  );
}

export function TrilhoNovo() {
  const t = useT();
  const pathname = usePathname();
  const menu = useMenuNovo();
  const aqui = grupoDaPagina(pathname, menu);
  const doTrilho = GRUPOS_NO_TRILHO.map((id) => menu.find((g) => g.id === id)).filter((g): g is GrupoNovo => !!g);
  const ajustes = menu.find((g) => g.id === "ajustes");
  return (
    <nav
      aria-label={t("Menu principal")}
      className="sticky top-[var(--faixas-de-cima,0px)] flex h-[calc(100dvh-var(--faixas-de-cima,0px))] w-[76px] shrink-0 flex-col items-center gap-1 border-r border-border bg-surface py-3"
    >
      <MarcaNoTrilho />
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
    <nav data-abas-do-grupo="" aria-label={`${t("Telas de")} ${t(grupo.label)}`} className="h-[45px] border-b border-border bg-surface">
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

