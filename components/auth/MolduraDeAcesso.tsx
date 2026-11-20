/**
 * A MOLDURA DAS TELAS DE ACESSO (base E, DESIGN.md 4 e 9).
 *
 * Uma moldura só para tudo o que se vê antes de entrar: fundo cinza do sistema
 * e um cartão branco no centro, com canto arredondado e sombra, sem borda. Quem
 * usa: a casca do grupo `(public)` (entrar, cadastro, senha, verificação em duas
 * etapas) e a página de descadastro, que mora fora do grupo.
 *
 * Aqui só há desenho. Nenhuma regra de acesso passa por este arquivo, e ele não
 * é `"use client"` de propósito: página de servidor e formulário do cliente
 * importam as mesmas classes.
 *
 * Largura: o cartão vai até 28rem. Em 390 de largura sobram 16px de cada lado e
 * 24px de respiro interno, sem rolagem horizontal.
 */
import * as React from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function MolduraDeAcesso({
  children,
  principal = false,
  className,
}: {
  children: React.ReactNode;
  /** A moldura é o conteúdo principal da página (vira `<main>`). */
  principal?: boolean;
  className?: string;
}) {
  const Caixa = principal ? "main" : "div";
  return (
    <Caixa className="flex min-h-dvh items-center justify-center bg-background px-4 py-8 text-foreground sm:px-6">
      <Card className={cn("w-full max-w-md space-y-6 p-6 sm:p-8", className)}>{children}</Card>
    </Caixa>
  );
}

/** Cabeça do cartão: o título e a frase de apoio, no centro. */
export const CABECA_DE_ACESSO = "space-y-1.5 text-center";

/** O `<h1>` da tela. É cabeça de cartão, por isso o papel de título de cartão. */
export const TITULO_DE_ACESSO = "ds-titulo-de-cartao text-balance text-foreground";

/** A frase de apoio embaixo do título. */
export const APOIO_DE_ACESSO = "text-[15px] leading-snug text-muted-foreground lg:text-sm";

/**
 * Avisos. Fundo tingido e texto escuro da mesma família, sem borda (DESIGN.md
 * 4.4). O papel (`role`) continua sendo de quem usa: o desenho não decide se é
 * alerta ou estado.
 */
const AVISO_BASE = "rounded-lg px-3.5 py-2.5 text-sm leading-snug";
export const AVISO_DE_ERRO = `${AVISO_BASE} bg-error-bg text-error-fg`;
export const AVISO_DE_SUCESSO = `${AVISO_BASE} bg-success-bg text-success-fg`;
export const AVISO_DE_ALERTA = `${AVISO_BASE} bg-warning-bg text-warning-fg`;

/** Bloco de "pronto, veja o seu e-mail": cinza do sistema dentro do cartão. */
export const BLOCO_DE_RETORNO = "rounded-lg bg-surface-elevated px-4 py-6 text-center";

/** Erro embaixo do campo. */
export const ERRO_DO_CAMPO = "text-[13px] text-error-fg";

/**
 * Link de texto. Azul de texto (`text-accent`) e 44px de altura para o dedo.
 * `inline-flex` para a altura valer também no link que vai no meio da frase.
 */
export const LINK_DE_ACESSO =
  "inline-flex min-h-11 items-center rounded-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500";

/** O olho que mostra e oculta a senha, dentro do campo. */
export const BOTAO_DO_OLHO =
  "absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:outline-hidden focus-visible:ring-inset";

/** Caixa de marcar com o texto ao lado: a linha inteira tem 44px. */
export const LINHA_DE_MARCAR = "flex min-h-11 cursor-pointer items-center gap-2.5 text-sm";
