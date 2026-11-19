"use client";

/**
 * NAUTILUS: A CASCA DA INTERFACE (base E, "Vidro Apple", DESIGN.md 7 e 8).
 *
 * Três peças, todas alimentadas por `montarMenuNovo` (lib/nautilus/menu-novo.ts):
 * - `TrilhoNovo`: o menu lateral do computador, uma barra de vidro arredondada
 *   com a marca e o nome da empresa no topo, as áreas no meio, Ajustes e a
 *   equipe online no pé.
 * - `CabecalhoDoGrupo`: a linha do título da área aberta, com as telas dela em
 *   controle segmentado (`CabecalhoDaTela`). Substituiu as abas sublinhadas.
 * - `BarraInferiorNova`: a barra do celular, uma pílula de vidro com Início,
 *   Conversas, o "+" no meio, Agenda, Clientes e "Mais".
 * A folha do "Mais" usa `MenuNovoNaGaveta`, em `menu-novo-base.tsx`.
 *
 * O que cada papel vê vem de `destinosDaInterface`, a mesma régua de sempre.
 */
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore, type ReactNode } from "react";

import { ContadorDoChat } from "@/components/chat-da-equipe/ContadorDoChat";
import { BotaoCriar } from "@/components/nautilus/BotaoCriar";
import { CabecalhoDaTela } from "@/components/nautilus/CabecalhoDaTela";
import { ContadorDaFila } from "@/components/shell/ContadorDaFila";
import { ContadorDeCasos } from "@/components/shell/ContadorDeCasos";
import { GavetaDeNavegacao } from "@/components/shell/MobileSidebar";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useChannelSessions } from "@/hooks/channels/useChannelSessions";
import { useT } from "@/hooks/i18n/useT";
import { usePrefetchPorIntencao } from "@/hooks/navigation/prefetchPorIntencao";
import { ATTENDANTS_KEY, type AttendantAvailability } from "@/hooks/team/useAttendants";
import { apiClient } from "@/lib/api/client";
import { useMarcaDaInstalacao } from "@/lib/branding/contexto";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { tagDeIdioma } from "@/lib/i18n/datas";
import {
  GRUPOS_NA_BARRA_DO_CELULAR,
  GRUPOS_NO_TRILHO,
  abaDaPagina,
  abasDosAjustes,
  abasVisiveis,
  grupoDaPagina,
  telaNoMais,
  type GrupoNovo,
  type IdDoGrupoNovo,
} from "@/lib/nautilus/menu-novo";
import { conexoesDoCabecalho } from "@/lib/channels/pilulas-de-conexao";
import { dataPorExtenso, saudacao, saudacaoComNome } from "@/lib/nautilus/saudacao";
import type { NavDestination } from "@/lib/navigation/registry";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import { usePecaDoRodape, type PecaDoRodape } from "@/lib/ui/rodape-ocupado";
import { cn } from "@/lib/utils";

import { ICONE_DO_GRUPO, useMenuNovo } from "./menu-novo-base";

export { MenuNovoNaGaveta } from "./menu-novo-base";

/**
 * O que a barra OCUPA no rodapé, para a casca descontar (contrato em
 * `lib/ui/rodape-ocupado.tsx`, issue #1305).
 *
 * `distancia: 0` porque a CAIXA da barra encosta na borda de baixo. Na base E a
 * pílula de vidro parece flutuar, mas o afastamento da borda, a área segura do
 * iPhone e a parte do "+" que passa da pílula são respiro de DENTRO desta caixa.
 * Assim a medida que o contrato lê já inclui tudo que o conteúdo precisa
 * descontar, e ninguém soma o afastamento por fora.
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
        // Estreito (até `xl`): ícone com o nome embaixo. Largo: ícone e rótulo
        // de 15px na mesma linha, em pílula.
        "relative flex w-full flex-col items-center gap-1 rounded-lg px-0.5 pt-2 pb-1.5 text-xs leading-tight",
        "xl:h-9 xl:flex-row xl:gap-2.5 xl:rounded-full xl:px-3 xl:py-0 xl:text-[14px]",
        "transition-[color,background-color,scale] duration-fast ease-out active:scale-[0.98]",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
        ativo
          ? "ds-pilula-ativa bg-accent font-semibold text-accent-foreground"
          : "text-foreground hover:bg-surface-elevated",
      )}
    >
      <Icone size={22} aria-hidden className="shrink-0 xl:size-[19px]" />
      <span className="w-full truncate text-center xl:w-auto xl:text-left">{t(grupo.label)}</span>
      <ContadorDoGrupo grupo={grupo} />
    </Link>
  );
}

function iniciais(nome: string | undefined): string {
  const partes = (nome ?? "")
    .replace(/[^\p{L}\s]/gu, " ")
    .trim()
    .split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "N";
}

/** O nome que a marca mostra: o que a empresa escolheu em Marca, senão o nome dela. */
function useNomeDaMarca(): string {
  const { activeOrg } = useAuth();
  const instalacao = useMarcaDaInstalacao();
  return activeOrg?.marca?.nome ?? activeOrg?.name ?? instalacao.name;
}

/**
 * O quadrado da marca: o logo da empresa, senão o da instalação, com a arte do
 * escuro quando houver. Sem logo nenhum, as iniciais do nome da marca (o que a
 * empresa escolheu em Marca, senão o nome dela).
 *
 * Mesma precedência de sempre (`||`: vazio é ausência de logo) e a mesma
 * proteção de contraste: sem arte própria para o escuro, o logo ganha fundo
 * claro no tema escuro. `<img>` e não `next/image` porque a URL vem de quem
 * hospeda e a imagem pré-buildada não conhece o domínio.
 */
export function MarcaNoTrilho() {
  const { activeOrg } = useAuth();
  const instalacao = useMarcaDaInstalacao();
  const nome = useNomeDaMarca();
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
        className="ds-pilula-ativa grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-accent text-[13px] font-bold text-accent-foreground"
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
      className={cn(
        "grid min-h-10 shrink-0 place-items-center rounded-md",
        !logoEscuro && "dark:bg-white dark:p-1 dark:shadow-sm",
      )}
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

/** A marca e o nome da empresa, no topo do menu. O nome só cabe no menu largo. */
function MarcaENome() {
  const nome = useNomeDaMarca();
  return (
    <div className="mb-2 flex items-center justify-center gap-3 xl:mb-5 xl:justify-start xl:px-1.5 xl:pt-1.5 xl:pb-1">
      <MarcaNoTrilho />
      <span className="hidden min-w-0 truncate text-[15px] font-semibold tracking-tight text-foreground lg:text-sm xl:block">
        {nome}
      </span>
    </div>
  );
}

/** Quantas pessoas o pé do menu mostra com avatar antes de resumir em "mais N". */
const MAXIMO_DE_ONLINE = 3;

/**
 * Quem da equipe está com o app aberto agora, no pé do menu: avatar com a
 * bolinha verde e os primeiros nomes embaixo. A lista é a mesma da tela Equipe
 * (`/api/v1/attendants/availability`, papel de atendente para cima), sem quem
 * está olhando. Quem não atende não vê o bloco, e erro de rede não vira aviso:
 * o pé só some.
 */
function EquipeOnline() {
  const t = useT();
  const idioma = useIdioma();
  const { user, activeOrg } = useAuth();
  const papel = activeOrg?.role ?? null;
  const podeVer = papel !== null && papel !== "viewer";
  const { data } = useQuery({
    queryKey: ATTENDANTS_KEY,
    queryFn: async () =>
      apiClient.get<{ data: AttendantAvailability[] }>("/api/v1/attendants/availability"),
    enabled: podeVer,
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: false,
  });
  if (!podeVer) return null;
  const online = (data?.data ?? []).filter((p) => p.present && p.user_id !== user.id);
  const primeiroNome = (p: AttendantAvailability) =>
    (p.name ?? p.email ?? "").trim().split(/[\s@]+/)[0] ?? "";
  const aVista = online.slice(0, MAXIMO_DE_ONLINE);
  const resto = online.length - aVista.length;
  const nomes = new Intl.ListFormat(tagDeIdioma(idioma), {
    style: "long",
    type: "conjunction",
  }).format([...aVista.map(primeiroNome), ...(resto > 0 ? [`${t("mais")} ${resto}`] : [])]);
  return (
    // Altura reservada: o bloco chega depois da primeira pintura, e sem a
    // reserva o item Ajustes pularia para cima quando a lista carrega.
    <div
      className="mt-1 hidden min-h-[76px] flex-col items-center justify-end gap-1.5 border-t border-border px-1 pt-3 pb-1 xl:flex"
      data-equipe-online=""
    >
      {online.length > 0 ? (
        <>
          <ul className="flex -space-x-1.5" aria-label={t("Equipe online agora")}>
            {aVista.map((p) => (
              <li key={p.user_id} className="relative" title={p.name ?? p.email ?? undefined}>
                <span className="grid h-9 w-9 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent-700 ring-2 ring-surface">
                  {iniciais(p.name ?? p.email ?? undefined)}
                </span>
                <span
                  aria-hidden
                  className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full bg-success ring-2 ring-surface"
                />
              </li>
            ))}
          </ul>
          <p className="w-full truncate text-center text-[13px] leading-snug text-muted-foreground">
            {nomes}
          </p>
        </>
      ) : data ? (
        <p className="w-full text-center text-[13px] leading-snug text-muted-foreground">
          {t("Só você online agora")}
        </p>
      ) : null}
    </div>
  );
}

export function TrilhoNovo() {
  const t = useT();
  const pathname = usePathname();
  const menu = useMenuNovo();
  const aqui = grupoDaPagina(pathname, menu);
  const doTrilho = GRUPOS_NO_TRILHO.map((id) => menu.find((g) => g.id === id)).filter(
    (g): g is GrupoNovo => !!g,
  );
  const ajustes = menu.find((g) => g.id === "ajustes");
  return (
    // O menu PARECE flutuar e OCUPA lugar. Quem gruda e mede a tela é este
    // `<nav>`, que continua na linha da casca; o afastamento da borda da janela
    // é respiro dele, e a barra de vidro é a caixa de dentro. Sem posição fora
    // do fluxo e sem margem no conteúdo para compensar
    // (tests/unit/barra-lateral-nao-flutua.test.ts).
    <nav
      aria-label={t("Menu principal")}
      // Respiro de 24px da borda da janela no computador largo, o do desenho
      // (era 12px e o menu parecia colado na quina).
      className="sticky top-[var(--faixas-de-cima,0px)] flex h-[calc(100dvh-var(--faixas-de-cima,0px))] w-[calc(var(--menu-estreito)+var(--space-3))] shrink-0 flex-col py-3 pl-3 xl:w-[calc(var(--menu-largo)+var(--space-6))] xl:py-6 xl:pl-6"
    >
      <div className="ds-vidro flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto rounded-2xl p-2 xl:p-3">
        <MarcaENome />
        {doTrilho.map((g) => (
          <ItemDoTrilho key={g.id} grupo={g} ativo={aqui?.id === g.id} />
        ))}
        <div className="mt-auto" />
        {ajustes ? (
          <ItemDoTrilho
            grupo={{ ...ajustes, href: ajustes.hub?.href ?? ajustes.href }}
            ativo={aqui?.id === "ajustes"}
          />
        ) : null}
        <EquipeOnline />
      </div>
    </nav>
  );
}

/** O contador de uma tela, ao lado do rótulo dela nas abas do cabeçalho. */
function contadorDaTela(d: NavDestination): ReactNode {
  if (d.contador === "fila") return <ContadorDaFila compacto={false} />;
  if (d.contador === "casos") return <ContadorDeCasos compacto={false} />;
  if (d.contador === "equipe") return <ContadorDoChat compacto={false} />;
  return null;
}

/**
 * Áreas cujas telas já não escrevem o próprio `<h1>`: nelas o título da casca é
 * o `<h1>` da página. Cada etapa de aba (2 a 9 do plano) tira os títulos soltos
 * das telas dela e põe a área aqui, para a página nunca ficar com dois `<h1>`
 * nem sem nenhum. Etapa 2: Início (Hoje e Radar). Etapa 3: Conversas. Etapa 4: Clientes.
 * Etapas 5 a 9: Divulgar, IA, Agenda, Resultados e Ajustes. As quatro primeiras
 * tiraram o `<h1>` das telas sem entrar aqui e ficaram sem título de nível 1 até
 * a Etapa 9; `tests/unit/base-e-titulo-da-casca.test.ts` agora cobra a lista.
 */
const AREAS_COM_TITULO_NA_CASCA: ReadonlySet<IdDoGrupoNovo> = new Set<IdDoGrupoNovo>([
  "inicio",
  "conversas",
  "clientes",
  "divulgar",
  "ia",
  "agenda",
  "resultados",
  "ajustes",
]);

/**
 * O minuto de agora, para a saudação e a data do Início. Sai de um relógio
 * externo (e não de `new Date()` na renderização) para o componente continuar
 * puro e para a saudação virar sozinha quando a tarde vira noite.
 */
const minutoDeAgora = () => Math.floor(Date.now() / 60_000);
function aCadaMeioMinuto(avisar: () => void): () => void {
  const id = setInterval(avisar, 30_000);
  return () => clearInterval(id);
}

/**
 * A linha do título da área aberta: o nome dela e as telas em controle
 * segmentado. Some quando a página não é de área nenhuma.
 */
export function CabecalhoDoGrupo() {
  const t = useT();
  const idioma = useIdioma();
  const { user, activeOrg } = useAuth();
  const pathname = usePathname();
  const busca = useSearchParams();
  const menu = useMenuNovo();
  const minuto = useSyncExternalStore(aCadaMeioMinuto, minutoDeAgora, minutoDeAgora);
  const grupo = grupoDaPagina(pathname, menu);
  // As pílulas de conexão só existem em Conversas (DESIGN.md 8). A consulta é a
  // mesma da bolinha de saúde do menu antigo e do seletor do inbox: uma chave
  // de cache só, e fora de Conversas ela nem é pedida.
  const emConversas = grupo?.id === "conversas";
  const canais = useChannelSessions({
    enabled: emConversas,
    refetchInterval: emConversas ? 30_000 : undefined,
  });
  if (!grupo) return null;
  const conexoes =
    emConversas && !canais.isError
      ? conexoesDoCabecalho(canais.data).map((c) => ({ rotulo: t(c.rotulo), estado: c.estado }))
      : [];
  // Saudação e data só na área Início (DESIGN.md 8), acima do título.
  const noInicio = grupo.id === "inicio";
  const agora = new Date(minuto * 60_000);
  const fuso = fusoUtilizavel(activeOrg?.timezone);
  const temAbas = grupo.itens.length >= 2 || !!grupo.hub;
  const aba = abaDaPagina(pathname, grupo);
  const noHub = grupo.hub ? pathname === grupo.hub.href : false;
  // A tela aberta que mora em "Mais": quem acende é o "Mais", e a trilha diz qual.
  const noMais = telaNoMais(grupo, aba);
  // Ajustes: as seções do índice no lugar das telas, e a trilha "Conta › Perfil"
  // abaixo do título (revisão visual de 18/11/2026).
  const ajustes =
    grupo.id === "ajustes" ? abasDosAjustes(grupo, pathname, busca?.get("secao")) : null;
  const abas = ajustes
    ? ajustes.abas.map((a) => ({ href: a.href, rotulo: t(a.label), ativa: a.ativa }))
    : temAbas
      ? [
          ...abasVisiveis(grupo, aba).map((d: NavDestination) => ({
            href: d.href,
            rotulo: t(d.label),
            ativa: aba === d.href,
            contador: contadorDaTela(d),
          })),
          ...(grupo.hub
            ? [
                {
                  href: grupo.hub.href,
                  rotulo: t(grupo.hub.label),
                  ativa: noHub || !!noMais,
                  abreMais: !grupo.semAbas,
                },
              ]
            : []),
        ]
      : [];
  return (
    <CabecalhoDaTela
      titulo={t(grupo.label)}
      tituloComo={AREAS_COM_TITULO_NA_CASCA.has(grupo.id) ? "h1" : "div"}
      saudacao={noInicio ? saudacaoComNome(t(saudacao(agora, fuso)), user.full_name) : undefined}
      data={noInicio ? dataPorExtenso(agora, tagDeIdioma(idioma), fuso) : undefined}
      abas={abas}
      conexoes={conexoes}
      rotuloDasAbas={`${t("Telas de")} ${t(grupo.label)}`}
      trilha={
        ajustes
          ? ajustes.trilha && {
              de: t(ajustes.trilha.de),
              href: ajustes.trilha.href,
              tela: t(ajustes.trilha.tela),
            }
          : noMais && grupo.hub
            ? { de: t(grupo.hub.label), href: grupo.hub.href, tela: t(telaDaTrilha(grupo, pathname, noMais).label) }
            : undefined
      }
      marcador={abas.length > 0 ? "com-abas" : "so-titulo"}
    />
  );
}

/**
 * O nome que a trilha "Mais › tela" mostra. A aba acesa pode ser a "casa" de
 * outra tela (`dentro`: o Histórico mora em Atividades), e a trilha dizia
 * "Mais › Atividades" com o Histórico aberto. A trilha nomeia a tela aberta:
 * o destino do grupo que mais se parece com o endereço, senão a aba.
 */
function telaDaTrilha(grupo: GrupoNovo, pathname: string, aba: NavDestination): NavDestination {
  const candidatos = grupo.itens.filter((d) => pathname === d.href || pathname.startsWith(`${d.href}/`));
  candidatos.sort((x, y) => y.href.length - x.href.length);
  return candidatos[0] ?? aba;
}

/** A ordem da barra do celular: dois grupos, o "+", dois grupos e "Mais". */
const METADE_DA_BARRA = 2;

/**
 * A barra do celular: pílula de vidro com Início, Conversas, o "+" redondo no
 * meio, Agenda, Clientes e "Mais", que abre o menu inteiro em folha.
 */
export function BarraInferiorNova() {
  const t = useT();
  const pathname = usePathname();
  const intencao = usePrefetchPorIntencao();
  const ancora = usePecaDoRodape(BARRA_INFERIOR);
  const menu = useMenuNovo();
  const aqui = grupoDaPagina(pathname, menu);
  const abas = GRUPOS_NA_BARRA_DO_CELULAR.map((id) => menu.find((g) => g.id === id)).filter(
    (g): g is GrupoNovo => !!g,
  );
  if (abas.length === 0) return null;
  const item = (g: GrupoNovo) => {
    const Icone = ICONE_DO_GRUPO[g.id];
    const ativo = aqui?.id === g.id;
    return (
      <li key={g.id} className="flex min-w-0 flex-1">
        <Link
          href={g.href}
          {...intencao(g.href)}
          aria-current={ativo ? "page" : undefined}
          className={cn(
            "relative flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full",
            "transition-[background-color,color,scale] duration-fast ease-out active:scale-[0.97]",
            "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
            // Ativo: ícone no grau 500 e rótulo no 700 (o rótulo tem 11px e o
            // 500 daria menos de 4,5:1), sobre o destaque suave.
            ativo ? "bg-accent-soft font-semibold text-accent-700" : "text-muted-foreground",
          )}
        >
          <Icone
            size={22}
            aria-hidden
            weight={ativo ? "fill" : "regular"}
            className={ativo ? "text-accent-500" : undefined}
          />
          <span className="w-full truncate text-center text-xs leading-tight">
            {t(g.label)}
          </span>
          <ContadorDoGrupo grupo={g} />
        </Link>
      </li>
    );
  };
  return (
    <nav
      ref={ancora}
      aria-label={t("Navegação rápida")}
      data-barra-inferior
      style={{ bottom: BARRA_INFERIOR.distancia }}
      // A caixa encosta no fundo e não recebe toque: quem recebe é a pílula. O
      // `pt-2` é a parte do "+" que passa da pílula; o `pb` é o afastamento da
      // borda, ou a área segura do iPhone quando ela for maior.
      className="pointer-events-none fixed inset-x-0 z-40 px-2.5 pt-2 pb-[max(var(--space-3),env(safe-area-inset-bottom,0px))] md:hidden"
    >
      <ul className="ds-vidro pointer-events-auto mx-auto flex max-w-md items-center rounded-full p-1">
        {abas.slice(0, METADE_DA_BARRA).map(item)}
        <li className="flex shrink-0 justify-center px-0.5">
          <BotaoCriar flutuante />
        </li>
        {abas.slice(METADE_DA_BARRA).map(item)}
        <li className="flex min-w-0 flex-1">
          <GavetaDeNavegacao ativo={!!aqui && !GRUPOS_NA_BARRA_DO_CELULAR.includes(aqui.id)} />
        </li>
      </ul>
    </nav>
  );
}
