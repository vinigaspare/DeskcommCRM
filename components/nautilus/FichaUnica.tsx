"use client";

/**
 * NAUTILUS: o corpo da ficha única do cliente, no desenho da base E.
 *
 * Uma página, sem abas: quatro números no topo e, embaixo, três colunas de
 * cartões no computador largo. À esquerda o que está em andamento (negócios,
 * conversas, a origem toque por toque e as tarefas abertas), no meio a linha do
 * tempo, à direita os dados cadastrais. No notebook são duas colunas (a linha do
 * tempo desce para baixo da primeira).
 *
 * No celular (desenho aprovado, revisão de 18/11/2026) não há os quatro números
 * e a ordem é a do desenho: Negócios, Linha do tempo e Dados, depois o resto.
 * Abaixo de `lg` a primeira coluna vira `contents` e cada seção ganha o seu
 * `order` na grade única.
 *
 * Cada seção lê da rota que já existe, então nada aqui decide o que a pessoa
 * pode ver: a RLS decide.
 */
import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import { format, formatDistanceToNow } from "date-fns";

import { useConversasDoCliente, useNegociosDoCliente } from "@/components/contacts/dados-da-ficha";
import { TimelineView } from "@/components/contacts/TimelineView";
import { ChannelLogo } from "@/components/inbox/ChannelLogo";
import { OrigemDaFicha } from "@/components/nautilus/OrigemDaFicha";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { useTasks } from "@/hooks/tasks/useTasks";
import { rotuloDoCanalDaConversa } from "@/lib/channels/estado";
import { TITULO_DE_SECAO_DA_FICHA } from "@/components/nautilus/PecasDaFicha";
import { formatValorDoNegocio } from "@/lib/money";
import {
  atendimentoDaConversa,
  esperandoResposta,
  ordenarConversas,
  ordenarNegocios,
  resumoDaFicha,
  tempoNaEtapa,
  textoDoTempoNaEtapa,
} from "@/lib/nautilus/ficha";
import {
  CaretRight,
  ChatCircle,
  Clock,
  ClockCounterClockwise,
  Kanban,
  ListChecks,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

// O contador ao lado do título saiu (revisão de 18/11/2026): o desenho não o tem,
// e a própria lista diz quantos são.
function SecaoDaFicha({
  id,
  titulo,
  acao,
  className,
  children,
}: {
  id: string;
  titulo: string;
  acao?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={cn("p-4 sm:p-5", className)} data-secao-da-ficha={id}>
      <div className="mb-3 flex items-center gap-2">
        {/* `h3`: o nome do contato é o `h2` da tela, e o título da área é o `h1` da casca. */}
        <h3 id={`${id}-titulo`} className={TITULO_DE_SECAO_DA_FICHA}>
          {titulo}
        </h3>
        {acao && <div className="ml-auto">{acao}</div>}
      </div>
      {children}
    </Card>
  );
}

/** Estado vazio da base E (DESIGN.md 9): ícone de linha, uma frase e, quando há, a ação que resolve. */
function Vazio({
  icone,
  children,
  acao,
}: {
  icone: ReactNode;
  children: ReactNode;
  acao?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-3 text-center">
      <span className="text-muted-foreground [&_svg]:size-7" aria-hidden>
        {icone}
      </span>
      <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">{children}</p>
      {acao}
    </div>
  );
}

function Falhou() {
  const t = useT();
  return (
    <p className="text-sm text-error-fg">{t("Não foi possível carregar. Atualize a página.")}</p>
  );
}

/** Duas linhas de 56px: a altura de dois itens, para o cartão não pular ao chegar. */
function Carregando() {
  return (
    <div className="space-y-2" aria-hidden>
      <div className="ds-esqueleto h-14 w-full rounded-lg" />
      <div className="ds-esqueleto h-14 w-full rounded-lg" />
    </div>
  );
}

/**
 * Um número do topo da ficha: rótulo pequeno e o valor em peso leve, nada mais
 * (o desenho aprovado tem ~74px de altura). A linha de apoio que existia aqui
 * saiu na revisão de 18/11/2026: a data exata vai no `title`, e o valor dos
 * negócios já está no cartão Negócios logo abaixo.
 */
function Quadro({
  rotulo,
  valor,
  dica,
  carregando = false,
}: {
  rotulo: string;
  valor: string;
  dica?: string | null;
  carregando?: boolean;
}) {
  return (
    <Card className="min-w-0 px-4 py-3 sm:px-5">
      <p className="text-[13px] leading-snug text-muted-foreground">{rotulo}</p>
      {carregando ? (
        <div className="ds-esqueleto mt-1 h-[31px] w-20 rounded-md" aria-hidden />
      ) : (
        <p className="ds-numero-medio mt-1 truncate text-foreground" title={dica ?? undefined}>
          {valor}
        </p>
      )}
    </Card>
  );
}

const ALVO =
  "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 transition-colors duration-fast hover:bg-surface-elevated focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

export function CorpoDaFicha({
  contactId,
  naBaseDesde,
  lateral,
  acaoSemConversa,
}: {
  contactId: string;
  naBaseDesde: string;
  lateral: ReactNode;
  /** A ação do estado vazio de Conversas (começar uma), quando a ficha pode oferecê-la. */
  acaoSemConversa?: ReactNode;
}) {
  const t = useT();
  const locale = useLocaleDeData();
  const conversas = useConversasDoCliente(contactId);
  const negocios = useNegociosDoCliente(contactId);
  const tarefas = useTasks({ contact_id: contactId, aberto: true });

  const listaDeConversas = useMemo(() => ordenarConversas(conversas.data ?? []), [conversas.data]);
  const listaDeNegocios = useMemo(() => ordenarNegocios(negocios.data ?? []), [negocios.data]);
  const resumo = resumoDaFicha({
    conversas: listaDeConversas,
    negocios: listaDeNegocios,
    tarefasAbertas: tarefas.tarefas.length,
  });
  const quando = (iso: string) => format(new Date(iso), "dd/MM/yyyy HH:mm", { locale });
  const faz = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true, locale });
  // O nome do funil só aparece quando o cliente tem negócio em mais de um: com
  // um funil só, ele repetiria em toda linha o que todo mundo já sabe.
  const variosFunis = new Set(listaDeNegocios.map((n) => n.funil)).size > 1;

  return (
    <div className="space-y-4" data-ficha-unica="">
      {/* No celular o desenho não tem os quatro números: vai direto ao Negócio. */}
      <div className="hidden gap-3 md:grid md:grid-cols-2 lg:grid-cols-4">
        <Quadro
          rotulo={t("Na base desde")}
          valor={format(new Date(naBaseDesde), "dd/MM/yyyy", { locale })}
        />
        <Quadro
          rotulo={t("Negócios abertos")}
          valor={String(resumo.negociosAbertos)}
          dica={resumo.valorAberto.length > 0 ? resumo.valorAberto.join(" + ") : null}
          carregando={negocios.isLoading}
        />
        <Quadro
          rotulo={t("Tarefas abertas")}
          valor={String(resumo.tarefasAbertas)}
          carregando={tarefas.carregando}
        />
        <Quadro
          rotulo={t("Última mensagem")}
          valor={resumo.ultimaMensagemEm ? faz(resumo.ultimaMensagemEm) : "—"}
          dica={resumo.ultimaMensagemEm ? quando(resumo.ultimaMensagemEm) : null}
          carregando={conversas.isLoading}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] xl:grid-cols-[minmax(0,19rem)_minmax(0,1fr)_minmax(0,21rem)]">
        {/* Abaixo de `lg` esta coluna vira `contents`: cada seção entra na grade
            única com o seu `order` (Negócios 1, Linha do tempo 2, Dados 3, o resto depois). */}
        <div className="min-w-0 max-lg:contents lg:col-start-1 lg:row-start-1 lg:space-y-4">
          <SecaoDaFicha id="negocios" titulo={t("Negócios")} className="max-lg:order-1">
            {negocios.isLoading ? (
              <Carregando />
            ) : negocios.isError ? (
              <Falhou />
            ) : listaDeNegocios.length === 0 ? (
              <Vazio icone={<Kanban />}>{t("Nenhum negócio com este cliente.")}</Vazio>
            ) : (
              <ul className="-mx-3 space-y-1">
                {listaDeNegocios.map((n) => {
                  const tempo = tempoNaEtapa(n);
                  return (
                    <li key={n.id}>
                      <Link
                        href={`/app/leads/${n.id}`}
                        className={cn(ALVO, "flex-col items-stretch gap-1.5")}
                      >
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base">
                          <span className="break-words">{n.title}</span>
                          {n.etapa && <Badge variant="secondary">{n.etapa}</Badge>}
                          {n.status === "won" && <Badge variant="success">{t("Ganho")}</Badge>}
                          {n.status === "lost" && <Badge variant="secondary">{t("Perdido")}</Badge>}
                          {n.relacionado && <Badge variant="outline">{t("Outro número")}</Badge>}
                          {variosFunis && n.funil && (
                            <span className="text-xs text-muted-foreground">{n.funil}</span>
                          )}
                        </span>
                        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          {/* O valor em negrito grande, sem ",00" quando é redondo
                              (a mesma régua do quadro do funil). */}
                          {n.value_cents ? (
                            <span className="text-xl font-bold tracking-[-0.01em] text-foreground tabular-nums">
                              {formatValorDoNegocio(n.value_cents, n.currency ?? "BRL", {
                                semCentavos: n.value_cents % 100 === 0,
                              })}
                            </span>
                          ) : (
                            <span className="text-[15px] text-muted-foreground lg:text-sm">
                              {t("Sem valor")}
                            </span>
                          )}
                          {/* Há quanto tempo o negócio aberto está na etapa. Em
                              âmbar só quando está PARADO pela régua do Início
                              (`tempoNaEtapa`); antes disso, selo neutro. */}
                          {tempo && (
                            <Badge
                              variant={tempo.parado ? "warning" : "secondary"}
                              className="shrink-0"
                            >
                              <Clock size={12} aria-hidden />
                              {textoDoTempoNaEtapa(tempo, t)}
                            </Badge>
                          )}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </SecaoDaFicha>

          <SecaoDaFicha id="conversas" titulo={t("Conversas")} className="max-lg:order-4">
            {conversas.isLoading ? (
              <Carregando />
            ) : conversas.isError ? (
              <Falhou />
            ) : listaDeConversas.length === 0 ? (
              <Vazio icone={<ChatCircle />} acao={acaoSemConversa}>
                {t("Nenhuma conversa com este cliente ainda.")}
              </Vazio>
            ) : (
              <ul className="-mx-3 space-y-1">
                {listaDeConversas.map((c) => {
                  const canal = rotuloDoCanalDaConversa(c.channel_sessions, t);
                  const espera = esperandoResposta(c);
                  return (
                    <li key={c.id}>
                      <Link
                        href={`/app/inbox?id=${c.id}`}
                        className={cn(ALVO, "group items-start")}
                      >
                        <span className="mt-0.5 shrink-0">
                          <ChannelLogo channel={c.channel_sessions ?? null} size={20} />
                        </span>
                        <span className="min-w-0 flex-1">
                          {c.last_message_preview && (
                            <span className="line-clamp-2 text-[15px] leading-snug text-foreground lg:text-sm">
                              {c.last_message_preview}
                            </span>
                          )}
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {atendimentoDaConversa(c, t)}
                            </span>
                            {canal && <span>{canal}</span>}
                            {c.last_message_at && (
                              <span className="tabular-nums">{quando(c.last_message_at)}</span>
                            )}
                            {espera && <Badge variant="warning">{t("Esperando resposta")}</Badge>}
                          </span>
                        </span>
                        {c.unread_count_for_assignee > 0 && (
                          <span
                            className="shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-foreground tabular-nums"
                            aria-label={`${c.unread_count_for_assignee} ${t("sem ler")}`}
                          >
                            {c.unread_count_for_assignee}
                          </span>
                        )}
                        <CaretRight
                          size={14}
                          className="mt-1 shrink-0 text-muted-foreground transition-transform duration-fast group-hover:translate-x-0.5"
                          aria-hidden
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </SecaoDaFicha>

          <SecaoDaFicha
            id="tarefas"
            titulo={t("Tarefas abertas")}
            className="max-lg:order-5"
            acao={
              <Link href="/app/tasks" className="text-sm font-medium text-accent hover:underline">
                {t("Ver todas")}
              </Link>
            }
          >
            {tarefas.carregando ? (
              <Carregando />
            ) : tarefas.falhou ? (
              <Falhou />
            ) : tarefas.tarefas.length === 0 ? (
              <Vazio icone={<ListChecks />}>{t("Nenhuma tarefa aberta para este cliente.")}</Vazio>
            ) : (
              <ul className="divide-y divide-border">
                {tarefas.tarefas.map((tarefa) => (
                  <li
                    key={tarefa.id}
                    className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2"
                  >
                    <span className="min-w-0 flex-1 text-[15px] break-words lg:text-sm">
                      {tarefa.title}
                    </span>
                    <Badge variant="secondary" className="shrink-0">
                      <Clock size={12} aria-hidden />
                      {tarefa.due_date ? quando(tarefa.due_date) : t("Sem prazo")}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </SecaoDaFicha>

          <SecaoDaFicha id="origem" titulo={t("Origem")} className="max-lg:order-6">
            <OrigemDaFicha contactId={contactId} />
          </SecaoDaFicha>
        </div>

        <aside
          className="min-w-0 space-y-4 max-lg:order-3 lg:col-start-2 lg:row-span-2 lg:row-start-1 xl:col-start-3 xl:row-span-1"
          aria-label={t("Dados do cliente")}
        >
          {lateral}
        </aside>

        <div className="min-w-0 max-lg:order-2 lg:col-start-1 lg:row-start-2 xl:col-start-2 xl:row-start-1">
          <SecaoDaFicha id="linha-do-tempo" titulo={t("Linha do tempo")}>
            <TimelineView
              contactId={contactId}
              vazio={
                <Vazio icone={<ClockCounterClockwise />}>
                  {t("Nenhuma atividade registrada ainda.")}
                </Vazio>
              }
            />
          </SecaoDaFicha>
        </div>
      </div>
    </div>
  );
}
