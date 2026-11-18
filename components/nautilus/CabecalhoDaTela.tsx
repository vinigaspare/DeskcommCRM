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
import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/controle-segmentado";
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

export function CabecalhoDaTela({
  titulo,
  tituloComo = "h1",
  saudacao,
  data,
  abas = [],
  rotuloDasAbas,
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
  return (
    <header
      data-cabecalho-da-tela=""
      {...(marcador ? { "data-abas-do-grupo": marcador } : {})}
      className={cn("px-4 sm:px-6", className)}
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
            <p className="text-[13px] leading-snug text-muted-foreground first-letter:uppercase" suppressHydrationWarning>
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
        </Titulo>
        {temAbas ? (
          <nav
            aria-label={rotuloDasAbas}
            className="order-3 flex h-[52px] min-w-0 basis-full items-start md:order-2 md:h-auto md:flex-1 md:basis-auto md:items-center"
          >
            <div className={trilhoSegmentado}>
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
              <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", COR_DO_PONTO[c.estado])} />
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
    </header>
  );
}
