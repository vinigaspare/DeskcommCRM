"use client";

/**
 * NAUTILUS, base E: O CABEÇALHO DA TELA (DESIGN.md 8).
 *
 * Um componente só para a linha do título de toda tela. Da esquerda para a
 * direita: título grande, abas da área em controle segmentado de vidro (com
 * contador quando houver) e, à direita, o estado das conexões e o botão
 * principal. Saudação e data só no Início, acima do título.
 *
 * No celular o título fica na primeira linha, com o botão principal ao lado, e
 * as abas vão para a segunda, rolando para o lado quando não cabem.
 *
 * ─── Quem usa ──────────────────────────────────────────────────────────────
 *
 * A casca (`CabecalhoDoGrupo`, em `MenuNovo.tsx`) já o desenha em toda tela do
 * app, com o nome da área e as telas dela. Cada tela põe o que é dela no lado
 * direito com `NoCabecalho`, sem a casca precisar conhecer a tela: o botão
 * principal ("Nova conversa"), um seletor, um filtro. Basta pôr o botão como
 * filho de `NoCabecalho` em qualquer ponto da página.
 *
 * ─── A altura é fixa, e isso é contrato ────────────────────────────────────
 *
 * A grade do Inbox, o quadro do funil e os Casos calculam a própria altura
 * descontando `--abas-do-grupo` (`app/interface-nova.css`). As três alturas
 * daqui (`ALTURA_DO_CABECALHO`) são as mesmas de lá, e
 * `tests/unit/altura-desconta-as-abas-do-grupo.test.ts` reprova quando divergem.
 */
import type { Icon as IconeDaPhosphor } from "@phosphor-icons/react";
import Link from "next/link";
import { forwardRef, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button, type ButtonProps } from "@/components/ui/button";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/controle-segmentado";
import { CaretDown, CaretRight } from "@/lib/ui/icons";
import { usePrefetchPorIntencao } from "@/hooks/navigation/prefetchPorIntencao";
import { cn } from "@/lib/utils";

/** As classes de altura da linha do título. Os números moram também no CSS. */
export const ALTURA_DO_CABECALHO = {
  /** Celular com abas: linha do título e linha das abas. */
  comAbas: "h-[104px]",
  /** Celular sem abas: só a linha do título. */
  soTitulo: "h-[52px]",
  /** Computador: uma linha só. */
  computador: "md:h-[64px]",
} as const;

export interface AbaDoCabecalho {
  href: string;
  rotulo: string;
  ativa: boolean;
  /** Selo de contagem ao lado do rótulo (por exemplo, o contador da fila). */
  contador?: ReactNode;
  /** A opção "Mais" do grupo: leva a seta para baixo do desenho. */
  abreMais?: boolean;
}

export type EstadoDaConexao = "ok" | "atencao" | "fora";

export interface ConexaoDoCabecalho {
  rotulo: string;
  estado: EstadoDaConexao;
}

const COR_DO_PONTO: Record<EstadoDaConexao, string> = {
  ok: "bg-success",
  atencao: "bg-warning",
  fora: "bg-neutral-400",
};

const SLOT = "data-cabecalho-direita";

function inscreverNoSlot(avisar: () => void): () => void {
  // O slot nasce e some com a casca; o observador avisa quando isso muda.
  const observador = new MutationObserver(avisar);
  observador.observe(document.body, { childList: true, subtree: true });
  return () => observador.disconnect();
}
const lerSlot = (): Element | null => document.querySelector(`[${SLOT}]`);
const semSlot = (): null => null;

/**
 * Põe o conteúdo no lado direito do cabeçalho que a casca desenhou: o botão
 * principal da tela, um seletor, um filtro. Fora da casca (tela pública, teste
 * isolado) não desenha nada, porque não há cabeçalho onde entrar.
 */
export function NoCabecalho({ children }: { children: ReactNode }) {
  const slot = useSyncExternalStore(inscreverNoSlot, lerSlot, semSlot);
  return slot ? createPortal(children, slot) : null;
}

/**
 * O botão principal que a tela põe no cabeçalho com `NoCabecalho`: um por tela.
 *
 * No computador é a pílula azul com o ícone e o nome. No celular vira o círculo
 * azul de 44px só com o ícone, em traço grosso (peso `bold`), porque o traço
 * fino some no azul (revisão visual de 18/11/2026, lote 3: cada tela desenhava
 * o seu, de um jeito). O nome acessível é o mesmo nas duas larguras.
 *
 * O resto das ações da tela não entra no cabeçalho do celular: vai para dentro
 * da tela (um "…" ao lado da busca, um link no cartão), sem perder função.
 *
 * Com `href` é um link; sem, um botão. Encaixa em gatilho (`DialogTrigger
 * asChild`): repassa a referência e os atributos.
 */
export const BotaoDoCabecalho = forwardRef<
  HTMLButtonElement,
  Omit<ButtonProps, "children" | "asChild"> & {
    icone: IconeDaPhosphor;
    /** O nome do botão: aparece no computador e é o nome acessível no celular. */
    rotulo: string;
    /** O que se lê no computador, quando diferente do nome ("Convidar"). */
    rotuloVisivel?: string;
    href?: string;
  }
>(function BotaoDoCabecalho(
  { icone: Icone, rotulo, rotuloVisivel, href, className, onClick, ...props },
  ref,
) {
  // Lote 5 (revisão no celular): no celular o botão da tela vira círculo
  // branco. Azul cheio, ele repetia o "+" da barra de baixo, outro círculo azul
  // com outra ação; o azul cheio no celular fica só com o "+" de criar.
  const classe = cn(
    "shrink-0 max-md:w-11 max-md:px-0 max-md:[&_svg]:size-5",
    !props.variant || props.variant === "default"
      ? "max-md:bg-surface max-md:text-accent-700 max-md:shadow-sm max-md:hover:bg-surface-elevated"
      : null,
    className,
  );
  const conteudo = (
    <>
      <Icone weight="bold" aria-hidden />
      <span className="max-md:sr-only">{rotuloVisivel ?? rotulo}</span>
    </>
  );
  if (href) {
    return (
      <Button asChild className={classe} {...props}>
        <Link href={href} prefetch={false} aria-label={rotulo}>
          {conteudo}
        </Link>
      </Button>
    );
  }
  return (
    <Button ref={ref} aria-label={rotulo} className={classe} onClick={onClick} {...props}>
      {conteudo}
    </Button>
  );
});

export function CabecalhoDaTela({
  titulo,
  tituloComo = "h1",
  saudacao,
  data,
  abas = [],
  rotuloDasAbas,
  trilha,
  conexoes = [],
  acao,
  marcador,
  className,
}: {
  titulo: string;
  /**
   * `h1` é o padrão: um por tela. A casca passa `div` enquanto a tela de baixo
   * ainda escreve o próprio `<h1>` (as telas migram nas etapas das abas).
   */
  tituloComo?: "h1" | "div";
  /** Só no Início: "Boa tarde, Marina". */
  saudacao?: string;
  /** Só no Início: "Sábado, 14 de novembro". */
  data?: string;
  abas?: readonly AbaDoCabecalho[];
  /** Nome da navegação das abas para leitor de tela: "Telas de Conversas". */
  rotuloDasAbas?: string;
  conexoes?: readonly ConexaoDoCabecalho[];
  /**
   * Quando a tela aberta mora em "Mais": a trilha "Mais › Uso e orçamento" do
   * desenho. No computador fica logo abaixo do título; no celular, ao lado dele.
   */
  trilha?: { de: string; href: string; tela: string };
  /** O botão principal da tela. Um por tela. */
  acao?: ReactNode;
  /**
   * Só a casca passa: publica a altura para quem calcula a altura da tela
   * (`--abas-do-grupo`).
   */
  marcador?: "com-abas" | "so-titulo";
  className?: string;
}) {
  const intencao = usePrefetchPorIntencao();
  const Titulo = tituloComo;
  const temAbas = abas.length > 0;
  const trilhoRef = useRef<HTMLDivElement>(null);
  const ativa = abas.find((a) => a.ativa)?.href;
  // No celular o trilho rola para o lado: sem isto a aba aberta podia ficar fora
  // da vista (Chamadas, Conhecimento, Faturamento), e a pessoa não via onde está.
  useEffect(() => {
    const trilho = trilhoRef.current;
    const alvo = trilho?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!trilho || !alvo || trilho.scrollWidth <= trilho.clientWidth) return;
    // Lote 5: a rolagem para no começo de uma aba INTEIRA (a anterior à aberta,
    // ou a própria se for a primeira). Centralizar deixava meia palavra na borda
    // esquerda ("tatos", "unil"), que lia como tela quebrada.
    const anterior = alvo.previousElementSibling as HTMLElement | null;
    trilho.scrollLeft = Math.max(0, (anterior ?? alvo).offsetLeft - 4);
  }, [ativa]);
  return (
    <header
      data-cabecalho-da-tela=""
      {...(marcador ? { "data-abas-do-grupo": marcador } : {})}
      className={cn("relative px-4 sm:px-6", trilha && "md:mb-7", className)}
    >
      {saudacao ? (
        // `suppressHydrationWarning`: a saudação e a data dependem da hora, e o
        // servidor e o navegador podem renderizar em minutos diferentes na
        // virada do período ou do dia.
        <div className="pt-1" data-saudacao="">
          <p className="ds-saudacao text-foreground" suppressHydrationWarning>
            {saudacao}
          </p>
          {data ? (
            <p
              className="text-[13px] leading-snug text-muted-foreground first-letter:uppercase"
              suppressHydrationWarning
            >
              {data}
            </p>
          ) : null}
        </div>
      ) : null}
      <div
        className={cn(
          "flex flex-wrap content-start items-center gap-x-3 md:flex-nowrap md:gap-x-4",
          temAbas ? ALTURA_DO_CABECALHO.comAbas : ALTURA_DO_CABECALHO.soTitulo,
          ALTURA_DO_CABECALHO.computador,
        )}
      >
        {/* No celular o título ocupa o que sobra da primeira linha e corta com
            reticências: assim o botão principal nunca cai para uma terceira
            linha, que estouraria a altura fixa. */}
        <Titulo className="ds-titulo-de-tela order-1 flex h-[52px] min-w-0 flex-1 items-center text-foreground md:h-auto md:flex-none">
          <span className="truncate">{titulo}</span>
          {trilha ? (
            // No celular a trilha cabe ao lado do título; no computador ela
            // desce para baixo dele, no respiro antes do conteúdo.
            <span className="ml-2 min-w-0 truncate text-[15px] font-normal tracking-normal text-muted-foreground md:hidden lg:text-sm">
              › {trilha.tela}
            </span>
          ) : null}
        </Titulo>
        {temAbas ? (
          <nav
            aria-label={rotuloDasAbas}
            className="order-3 flex h-[52px] min-w-0 basis-full items-start md:order-2 md:h-auto md:flex-1 md:basis-auto md:items-center"
          >
            <div ref={trilhoRef} className={trilhoSegmentado}>
              {abas.map((aba) => (
                <Link
                  key={aba.href}
                  href={aba.href}
                  {...intencao(aba.href)}
                  aria-current={aba.ativa ? "page" : undefined}
                  className={opcaoSegmentada(aba.ativa)}
                >
                  {aba.rotulo}
                  {aba.contador}
                  {aba.abreMais ? (
                    <CaretDown size={14} weight="bold" aria-hidden className="-mr-0.5" />
                  ) : null}
                </Link>
              ))}
            </div>
          </nav>
        ) : null}
        <div className="order-2 flex shrink-0 items-center gap-2 md:order-3 md:ml-auto">
          {conexoes.map((c) => (
            <span
              key={c.rotulo}
              className="ds-vidro inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-foreground [--vidro-sombra:var(--shadow-xs)] md:px-3"
            >
              <span
                aria-hidden
                className={cn("h-2 w-2 shrink-0 rounded-full", COR_DO_PONTO[c.estado])}
              />
              <span className="max-md:sr-only">{c.rotulo}</span>
            </span>
          ))}
          {acao}
          {/* O que a tela aberta põe aqui com `<NoCabecalho>`. Só no cabeçalho da
              casca (o que tem `marcador`), para existir um slot por página.
              `contents` para o que entrar ser irmão do botão principal, sem
              caixa no meio. */}
          {marcador ? <div {...{ [SLOT]: "" }} className="contents" /> : null}
        </div>
      </div>
      {trilha ? (
        <nav
          aria-label={trilha.de}
          // Lote 5: 13px e com espaço reservado (`md:mb-7` no cabeçalho). Solta
          // e com 15px, ela encostava no primeiro cartão de sete telas.
          className="absolute top-full left-4 z-[1] mt-1.5 hidden items-center gap-1 text-[13px] text-muted-foreground sm:left-6 md:flex"
        >
          <Link
            href={trilha.href}
            prefetch={false}
            className="rounded-md hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            {trilha.de}
          </Link>
          <CaretRight size={12} aria-hidden />
          <span aria-current="page">{trilha.tela}</span>
        </nav>
      ) : null}
    </header>
  );
}
