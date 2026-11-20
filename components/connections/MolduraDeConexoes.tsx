"use client";

/**
 * A MOLDURA DE CONEXÕES (base E, Etapa 3).
 *
 * Uma faixa de cima (o aviso do modo de teste e as ações gerais) e, embaixo,
 * mestre e detalhe: a lista de canais à esquerda e o cartão do que está aberto
 * à direita. Duas rotas a desenham: `/app/connections` e a da loja, que mora
 * dentro de Conexões no grupo E-commerce.
 *
 * No celular a lista ocupa a tela. Quando o endereço pede um detalhe
 * (`detalheAberto`), ele entra no lugar da lista, com o "voltar" em cima.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { BotaoDoCabecalho, NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/hooks/i18n/useT";
import { CaretLeft, Info, Plus } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { ENDERECO_DA_LOJA, enderecoDeConexoes } from "./canais-da-lista";

export function MolduraDeConexoes({
  acoes,
  lista,
  detalheAberto,
  children,
}: {
  /** As ações gerais, à direita do aviso. */
  acoes?: ReactNode;
  lista: ReactNode;
  /** No celular: mostra o detalhe no lugar da lista. No computador não muda nada. */
  detalheAberto: boolean;
  /** O detalhe do que está aberto. Vai dentro do cartão da direita. */
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className={cn("flex flex-wrap items-center gap-2", detalheAberto && "max-lg:hidden")}>
        <p className="flex min-w-0 flex-1 basis-72 items-center gap-2 rounded-2xl bg-info-bg px-4 py-2 text-[13px] leading-snug text-info-fg sm:rounded-full">
          <Info size={18} aria-hidden className="shrink-0" />
          {t(
            "Canal novo começa em modo de teste: a IA só responde números autorizados até você liberar ao público.",
          )}
        </p>
        {/* A altura fica reservada: as ações só nascem quando a lista de canais
            chega, e no celular a linha delas empurrava a tela inteira. */}
        {acoes ? (
          <div className="flex min-h-11 flex-wrap items-center gap-2 lg:min-h-8">{acoes}</div>
        ) : null}
      </div>

      {/* As duas colunas fecham na mesma altura no computador: o detalhe
          estica até o fim da lista, sem fundo cinza vazio embaixo dele. */}
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] lg:items-stretch">
        <nav aria-label={t("Canais")} className={cn("min-w-0", detalheAberto && "max-lg:hidden")}>
          {lista}
        </nav>
        <div className={cn("flex min-w-0 flex-col gap-3", !detalheAberto && "max-lg:hidden")}>
          <Link
            href="/app/connections"
            className="ds-vidro inline-flex min-h-11 items-center gap-2 self-start rounded-full px-4 text-[15px] font-medium text-foreground transition-colors duration-fast hover:text-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:hidden lg:text-sm"
          >
            <CaretLeft size={16} aria-hidden />
            {t("Conexões")}
          </Link>
          <Card data-testid="detalhe-do-canal" className="min-w-0 p-4 sm:p-5 lg:flex-1">
            {children}
          </Card>
        </div>
      </div>
    </div>
  );
}

export interface OpcaoDeConectar {
  rotulo: string;
  /** Leva a outro lugar: a aba do tipo, ou a tela própria do canal. */
  href?: string;
  /** Age na própria tela: o WhatsApp por QR abre o código na hora. */
  onEscolher?: () => void;
  desligada?: boolean;
}

/**
 * As opções do botão "Conectar canal": um tipo por linha, na ordem dos grupos
 * da lista. O que cada uma faz é o que a tela daquele tipo já fazia; aqui só
 * está a porta.
 */
export function opcoesDeConectar({
  t,
  graphParceiro,
  comLoja,
  aoPedirQr,
  qrDesligado,
}: {
  t: (texto: string) => string;
  graphParceiro: { label: string } | null;
  comLoja: boolean;
  /** Sem isto, a opção do QR só leva à tela dos números. */
  aoPedirQr?: () => void;
  qrDesligado?: boolean;
}): OpcaoDeConectar[] {
  return [
    aoPedirQr
      ? { rotulo: t("WhatsApp por QR"), onEscolher: aoPedirQr, desligada: qrDesligado }
      : {
          rotulo: t("WhatsApp por QR"),
          href: enderecoDeConexoes({ aba: "numeros", detalhe: true }),
        },
    { rotulo: t("API Oficial (Meta)"), href: enderecoDeConexoes({ aba: "oficial" }) },
    { rotulo: t("Provedor parceiro"), href: enderecoDeConexoes({ aba: "parceiro" }) },
    ...(graphParceiro
      ? [{ rotulo: graphParceiro.label, href: enderecoDeConexoes({ aba: "graph" }) }]
      : []),
    { rotulo: t("Redes sociais"), href: enderecoDeConexoes({ aba: "sociais" }) },
    { rotulo: "Instagram", href: "/app/settings/instagram" },
    ...(comLoja ? [{ rotulo: "Nuvemshop", href: ENDERECO_DA_LOJA }] : []),
    { rotulo: t("E-mail"), href: "/app/settings/email" },
    { rotulo: t("Chat do site"), href: "/app/settings/chat-do-site" },
    { rotulo: t("Telefone"), href: enderecoDeConexoes({ aba: "telefonia" }) },
    { rotulo: t("Chamada de voz"), href: enderecoDeConexoes({ aba: "voz" }) },
  ];
}

/**
 * O botão "Conectar canal". Aparece duas vezes na tela, com as mesmas opções:
 * no cabeçalho da casca (`noCabecalho`), como botão principal, e no pé da lista.
 */
export function MenuDeConectar({
  opcoes,
  noCabecalho = false,
}: {
  opcoes: readonly OpcaoDeConectar[];
  noCabecalho?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const menu = (
    <DropdownMenu>
      {/* Um gatilho por variante: a cerca `controle-decorativo` reconhece o
          botão de menu pelo `<…Trigger asChild>` logo acima dele. */}
      {noCabecalho ? (
        <DropdownMenuTrigger asChild>
          {/* O botão de cabeçalho de toda tela (`BotaoDoCabecalho`): no celular,
              o círculo de 44px só com o ícone, como nas outras telas; aqui era
              um botão próprio de 48px. */}
          <BotaoDoCabecalho
            icone={Plus}
            rotulo={t("Conectar canal")}
            data-testid="conectar-canal"
          />
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            // O do pé da lista é o mesmo convite, em azul de destaque e sem
            // preenchimento: o principal da tela é o do cabeçalho.
            className="w-full border border-accent-500 font-semibold text-accent hover:bg-accent-soft"
            aria-label={t("Conectar canal")}
            data-testid="conectar-canal-na-lista"
          >
            <Plus aria-hidden />
            <span>{t("Conectar canal")}</span>
          </Button>
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align={noCabecalho ? "end" : "start"} className="min-w-56">
        {opcoes.map((opcao) => (
          <DropdownMenuItem
            key={opcao.rotulo}
            disabled={opcao.desligada}
            onSelect={() => {
              if (opcao.onEscolher) opcao.onEscolher();
              else if (opcao.href) router.push(opcao.href);
            }}
          >
            {opcao.rotulo}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return noCabecalho ? <NoCabecalho>{menu}</NoCabecalho> : menu;
}
