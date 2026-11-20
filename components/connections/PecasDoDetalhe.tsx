"use client";

/**
 * AS PEÇAS DO DETALHE DE UM CANAL (base E, Etapa 3).
 *
 * O cartão da direita da tela de Conexões tem sempre o mesmo esqueleto: um
 * cabeçalho (ícone, nome, o que identifica o canal e o selo do estado), seções
 * com título de cartão e linhas separadas por um fio, e uma linha de ações no
 * pé. As peças moram aqui para os tipos de canal não redesenharem o esqueleto
 * cada um do seu jeito.
 *
 * Nenhuma delas é cartão: o cartão é o da moldura, e cartão dentro de cartão
 * não entra (DESIGN.md 9). `Bloco` é a exceção declarada: os mesmos miolos
 * também aparecem FORA da moldura (no primeiro acesso), e lá continuam cartão.
 */
import type { HTMLAttributes, ReactNode } from "react";

import { Card } from "@/components/ui/card";
import {
  ChatsCircle,
  Check,
  EnvelopeSimple,
  Globe,
  InstagramLogo,
  Microphone,
  Phone,
  Storefront,
  WhatsappLogo,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import type { EstadoDaLinha, IconeDaLinha } from "./canais-da-lista";

const ICONE = {
  whatsapp: WhatsappLogo,
  instagram: InstagramLogo,
  redes: ChatsCircle,
  loja: Storefront,
  email: EnvelopeSimple,
  site: Globe,
  telefone: Phone,
  voz: Microphone,
} as const;

/** O ícone do tipo de canal. O verde é só do WhatsApp; o resto vai no azul vivo. */
export function IconeDoCanal({
  icone,
  size = 20,
  className,
}: {
  icone: IconeDaLinha;
  size?: number;
  className?: string;
}) {
  const Icone = ICONE[icone];
  return (
    <Icone
      size={size}
      aria-hidden
      className={cn(
        "shrink-0",
        icone === "whatsapp" ? "text-success" : "text-accent-500",
        className,
      )}
    />
  );
}

/** A cor do ponto de estado de uma linha da lista. */
export const COR_DO_PONTO: Record<EstadoDaLinha, string> = {
  conectado: "bg-success",
  atencao: "bg-warning",
  pausado: "bg-warning",
  caiu: "bg-error",
  desligado: "bg-neutral-400",
};

/** O tom do selo (`Badge`) de cada estado. */
export const TOM_DO_SELO: Record<EstadoDaLinha, "success" | "warning" | "error" | "neutral"> = {
  conectado: "success",
  atencao: "warning",
  pausado: "warning",
  caiu: "error",
  desligado: "neutral",
};

export function CabecalhoDoDetalhe({
  icone,
  titulo,
  subtitulo,
  selos,
  meta,
  children,
}: {
  icone: IconeDaLinha;
  /** O nome do canal. É o título da região: sai como `<h2>`. */
  titulo: ReactNode;
  /** O que identifica o canal: número, endereço da loja, conta. */
  subtitulo?: ReactNode;
  selos?: ReactNode;
  /** Texto cinza ao lado dos selos: "Verificado há…". */
  meta?: ReactNode;
  /** O lado direito: as abas do canal, um botão. */
  children?: ReactNode;
}) {
  return (
    // Base E, revisão de 18/11/2026: o ícone do canal solto e grande, sem o
    // quadrado cinza, e o nome maior que um título de cartão comum (é o
    // título do detalhe inteiro), como no desenho.
    // No computador o ícone desce para 36px e, sem linha de baixo, fica
    // centrado no título: alinhado pelo topo, o título sentava na metade de cima
    // dele. O `lg:text-[24px]` do título saiu: a regra de `ds-titulo-de-cartao`
    // vence qualquer utilitário, e a classe não fazia nada.
    <header
      className={cn(
        "flex flex-wrap items-start gap-x-4 gap-y-3",
        !subtitulo && !meta && "lg:items-center",
      )}
    >
      <IconeDoCanal icone={icone} size={44} className="mt-0.5 lg:mt-0 lg:size-9" />
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="ds-titulo-de-cartao min-w-0 break-words text-foreground">{titulo}</h2>
          {selos}
        </div>
        {subtitulo || meta ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[15px] leading-snug text-muted-foreground lg:text-sm">
            {subtitulo ? <span className="tabular-nums">{subtitulo}</span> : null}
            {meta}
          </p>
        ) : null}
      </div>
      {children ? (
        <div className="flex max-w-full flex-wrap items-center gap-2">{children}</div>
      ) : null}
    </header>
  );
}

export function SecaoDoDetalhe({
  titulo,
  children,
  className,
}: {
  titulo: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col", className)}>
      <h3 className="ds-titulo-de-cartao pb-1 text-foreground">{titulo}</h3>
      <div className="flex flex-col divide-y divide-border border-y border-border">{children}</div>
    </section>
  );
}

/** Uma linha da seção: o que é à esquerda, o controle ou o valor à direita. */
export function LinhaDoDetalhe({
  titulo,
  descricao,
  children,
  className,
}: {
  titulo?: ReactNode;
  descricao?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3", className)}
    >
      {titulo || descricao ? (
        <div className="min-w-0 flex-1 basis-56">
          {titulo ? (
            <p className="text-[15px] leading-snug text-foreground lg:text-sm">{titulo}</p>
          ) : null}
          {descricao ? (
            <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{descricao}</p>
          ) : null}
        </div>
      ) : null}
      {children ? (
        <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{children}</div>
      ) : null}
    </div>
  );
}

export interface PassoDaTrilha {
  rotulo: string;
  estado: "feito" | "atual" | "falta";
}

/**
 * A trilha do canal: Conectar, Testar com a equipe, Liberar ao público,
 * Acompanhar. Só MOSTRA onde o canal está; ninguém navega por ela, então os
 * passos são texto e não botão. É por isso que não usa `IndicadorDePassos`,
 * que é a régua dos fluxos em passos e desenha cada passo como botão.
 *
 * No computador fica deitada, com o fio entre os pontos; no celular fica em pé.
 */
export function TrilhaDoCanal({
  passos,
  rotulo,
}: {
  passos: readonly PassoDaTrilha[];
  rotulo: string;
}) {
  return (
    <ol aria-label={rotulo} data-trilha-do-canal="" className="flex flex-col gap-0 md:flex-row">
      {passos.map((passo, i) => {
        const ultimo = i === passos.length - 1;
        return (
          <li
            key={passo.rotulo}
            aria-current={passo.estado === "atual" ? "step" : undefined}
            className="relative flex min-w-0 flex-1 items-start gap-3 pb-4 last:pb-0 md:flex-col md:items-center md:gap-2 md:pb-0 md:text-center"
          >
            {/* O fio até o próximo passo: em pé no celular, deitado no computador. */}
            {ultimo ? null : (
              <span
                aria-hidden
                className={cn(
                  "absolute top-6 bottom-0 left-[11px] w-0.5 rounded-full md:top-[11px] md:right-[calc(-50%+16px)] md:bottom-auto md:left-[calc(50%+16px)] md:h-0.5 md:w-auto",
                  passo.estado === "feito" ? "bg-accent-500" : "bg-trilho",
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                "relative grid size-6 shrink-0 place-items-center rounded-full",
                passo.estado === "feito" && "bg-accent-500 text-accent-foreground",
                passo.estado === "atual" && "bg-surface ring-2 ring-accent-500 ring-inset",
                passo.estado === "falta" && "bg-trilho",
              )}
            >
              {passo.estado === "feito" ? <Check size={12} weight="bold" /> : null}
              {passo.estado === "atual" ? (
                <span className="size-2.5 rounded-full bg-accent-500" />
              ) : null}
            </span>
            <span
              className={cn(
                "min-w-0 text-[15px] leading-6 break-words md:leading-snug lg:text-sm",
                passo.estado === "atual" && "font-semibold text-accent",
                passo.estado === "feito" && "text-foreground",
                passo.estado === "falta" && "text-muted-foreground",
              )}
            >
              {passo.rotulo}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Um bloco de miolo que vive em dois lugares. Dentro da moldura é uma seção
 * separada por um fio; fora dela (primeiro acesso, teste isolado) é o cartão
 * de sempre.
 */
export function Bloco({
  naMoldura,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { naMoldura: boolean }) {
  if (!naMoldura) return <Card className={cn("p-4", className)} {...props} />;
  return (
    <div
      className={cn("border-t border-border pt-4 first:border-t-0 first:pt-0", className)}
      {...props}
    />
  );
}
