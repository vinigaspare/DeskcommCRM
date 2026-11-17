"use client";

/**
 * NAUTILUS: o corpo da ficha única do cliente, no desenho da base E.
 *
 * Uma página, sem abas: quatro números no topo e, embaixo, três colunas de
 * cartões no computador largo. À esquerda o que está em andamento (negócios,
 * conversas, a origem toque por toque e as tarefas abertas), no meio a linha do
 * tempo, à direita os dados cadastrais. No notebook são duas colunas (a linha do
 * tempo desce para baixo da primeira) e no celular, uma: a linha do tempo fica
 * por último, porque é longa e enterraria os dados.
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
import { formatCents } from "@/lib/money";
import {
  atendimentoDaConversa,
  esperandoResposta,
  ordenarConversas,
  ordenarNegocios,
  resumoDaFicha,
} from "@/lib/nautilus/ficha";
import { CaretRight, Clock } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

function SecaoDaFicha({
  id,
  titulo,
  total,
  acao,
  children,
}: {
  id: string;
  titulo: string;
  total?: number;
  acao?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="p-4 sm:p-5" data-secao-da-ficha={id}>
      <div className="mb-3 flex items-center gap-2">
        {/* `h3`: o nome do contato é o `h2` da tela, e o título da área é o `h1` da casca. */}
        <h3 id={`${id}-titulo`} className="ds-titulo-de-cartao text-foreground">
          {titulo}
        </h3>
        {total !== undefined && total > 0 && (
          <span className="rounded-full bg-neutro-bg px-2 py-0.5 text-xs font-medium tabular-nums text-neutro-fg">
            {total}
          </span>
        )}
        {acao && <div className="ml-auto">{acao}</div>}
      </div>
      {children}
    </Card>
  );
}

function Vazio({ children }: { children: ReactNode }) {
  return <p className="text-[15px] leading-snug text-muted-foreground">{children}</p>;
}

function Falhou() {
  const t = useT();
  return <p className="text-sm text-error-fg">{t("Não foi possível carregar. Atualize a página.")}</p>;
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

/** Um número do topo da ficha: rótulo pequeno e o valor em peso leve. */
function Quadro({
  rotulo,
  valor,
  detalhe,
  carregando = false,
}: {
  rotulo: string;
  valor: string;
  detalhe?: string | null;
  carregando?: boolean;
}) {
  return (
    <Card className="min-w-0 px-4 py-3.5 sm:px-5">
      <p className="text-[13px] leading-snug text-muted-foreground">{rotulo}</p>
      {carregando ? (
        <div className="ds-esqueleto mt-1.5 h-[31px] w-20 rounded-md" aria-hidden />
      ) : (
        <p className="ds-numero-medio mt-1.5 truncate text-foreground">{valor}</p>
      )}
      {/* A linha de apoio tem altura reservada: ela chega depois do número. */}
      <p className="mt-0.5 h-4 truncate text-xs text-muted-foreground">{carregando ? "" : (detalhe ?? "")}</p>
    </Card>
  );
}

const ALVO =
  "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 transition-colors duration-fast hover:bg-surface-elevated focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

export function CorpoDaFicha({
  contactId,
  naBaseDesde,
  lateral,
}: {
  contactId: string;
  naBaseDesde: string;
  lateral: ReactNode;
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

  return (
    <div className="space-y-4" data-ficha-unica="">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Quadro
          rotulo={t("Na base desde")}
          valor={format(new Date(naBaseDesde), "dd/MM/yyyy", { locale })}
        />
        <Quadro
          rotulo={t("Negócios abertos")}
          valor={String(resumo.negociosAbertos)}
          detalhe={resumo.valorAberto.length > 0 ? resumo.valorAberto.join(" + ") : null}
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
          detalhe={resumo.ultimaMensagemEm ? quando(resumo.ultimaMensagemEm) : null}
          carregando={conversas.isLoading}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] xl:grid-cols-[minmax(0,19rem)_minmax(0,1fr)_minmax(0,21rem)]">
        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1">
          <SecaoDaFicha id="negocios" titulo={t("Negócios")} total={listaDeNegocios.length}>
            {negocios.isLoading ? (
              <Carregando />
            ) : negocios.isError ? (
              <Falhou />
            ) : listaDeNegocios.length === 0 ? (
              <Vazio>{t("Nenhum negócio com este cliente.")}</Vazio>
            ) : (
              <ul className="-mx-3 space-y-1">
                {listaDeNegocios.map((n) => (
                  <li key={n.id}>
                    <Link href={`/app/leads/${n.id}`} className={cn(ALVO, "flex-wrap gap-y-1")}>
                      <span className="min-w-0 flex-1 basis-full">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px]">
                          <span className="break-words">{n.title}</span>
                          {n.etapa && <Badge variant="secondary">{n.etapa}</Badge>}
                          {n.status === "won" && <Badge variant="success">{t("Ganho")}</Badge>}
                          {n.status === "lost" && <Badge variant="secondary">{t("Perdido")}</Badge>}
                          {n.relacionado && <Badge variant="outline">{t("Outro número")}</Badge>}
                        </span>
                        {n.funil && <span className="block text-xs text-muted-foreground">{n.funil}</span>}
                      </span>
                      <span className="shrink-0 text-[17px] font-semibold tabular-nums">
                        {n.value_cents ? formatCents(n.value_cents, n.currency ?? "BRL") : t("Sem valor")}
                      </span>
                      {/* Há quanto tempo o negócio aberto está na etapa. É a data
                          da última troca de etapa, sem julgar se está parado: a
                          régua de risco é do Radar. */}
                      {n.status === "open" && n.stage_changed_at && (
                        <Badge variant="secondary" className="ml-auto shrink-0">
                          <Clock size={12} aria-hidden />
                          {t("Nesta etapa")} {faz(n.stage_changed_at)}
                        </Badge>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SecaoDaFicha>

          <SecaoDaFicha id="conversas" titulo={t("Conversas")} total={listaDeConversas.length}>
            {conversas.isLoading ? (
              <Carregando />
            ) : conversas.isError ? (
              <Falhou />
            ) : listaDeConversas.length === 0 ? (
              <Vazio>{t("Nenhuma conversa com este cliente ainda.")}</Vazio>
            ) : (
              <ul className="-mx-3 space-y-1">
                {listaDeConversas.map((c) => {
                  const canal = rotuloDoCanalDaConversa(c.channel_sessions, t);
                  const espera = esperandoResposta(c);
                  return (
                    <li key={c.id}>
                      <Link href={`/app/inbox?id=${c.id}`} className={cn(ALVO, "group items-start")}>
                        <span className="mt-0.5 shrink-0">
                          <ChannelLogo channel={c.channel_sessions ?? null} size={20} />
                        </span>
                        <span className="min-w-0 flex-1">
                          {c.last_message_preview && (
                            <span className="line-clamp-2 text-[15px] leading-snug text-foreground">
                              {c.last_message_preview}
                            </span>
                          )}
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">{atendimentoDaConversa(c, t)}</span>
                            {canal && <span>{canal}</span>}
                            {c.last_message_at && <span className="tabular-nums">{quando(c.last_message_at)}</span>}
                            {espera && <Badge variant="warning">{t("Esperando resposta")}</Badge>}
                          </span>
                        </span>
                        {c.unread_count_for_assignee > 0 && (
                          <span
                            className="shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-accent-foreground"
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
            total={tarefas.tarefas.length}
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
              <Vazio>{t("Nenhuma tarefa aberta para este cliente.")}</Vazio>
            ) : (
              <ul className="divide-y divide-border">
                {tarefas.tarefas.map((tarefa) => (
                  <li key={tarefa.id} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <span className="min-w-0 flex-1 break-words text-[15px]">{tarefa.title}</span>
                    <Badge variant="secondary" className="shrink-0">
                      <Clock size={12} aria-hidden />
                      {tarefa.due_date ? quando(tarefa.due_date) : t("Sem prazo")}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </SecaoDaFicha>

          <SecaoDaFicha id="origem" titulo={t("Origem")}>
            <OrigemDaFicha contactId={contactId} />
          </SecaoDaFicha>
        </div>

        <aside
          className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 xl:col-start-3 xl:row-span-1"
          aria-label={t("Dados do cliente")}
        >
          {lateral}
        </aside>

        <div className="min-w-0 lg:col-start-1 lg:row-start-2 xl:col-start-2 xl:row-start-1">
          <SecaoDaFicha id="linha-do-tempo" titulo={t("Linha do tempo")}>
            <TimelineView contactId={contactId} />
          </SecaoDaFicha>
        </div>
      </div>
    </div>
  );
}
