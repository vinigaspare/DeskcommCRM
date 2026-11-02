"use client";

/**
 * NAUTILUS: o corpo da ficha única do cliente (só com a interface nova).
 *
 * Uma página, sem abas: faixa de resumo no topo, depois conversas de todos os
 * canais, negócios, a origem (toque por toque), tarefas abertas e a linha do tempo; os dados cadastrais
 * ficam na coluna ao lado (no celular, embaixo). Cada seção lê da rota que já
 * existe, então nada aqui decide o que a pessoa pode ver: a RLS decide.
 */
import { useMemo, type ComponentType, type ReactNode } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { useQuery } from "@tanstack/react-query";

import { TimelineView } from "@/components/contacts/TimelineView";
import { ChannelLogo } from "@/components/inbox/ChannelLogo";
import { OrigemDaFicha } from "@/components/nautilus/OrigemDaFicha";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { useTasks } from "@/hooks/tasks/useTasks";
import { apiClient } from "@/lib/api/client";
import { rotuloDoCanalDaConversa } from "@/lib/channels/estado";
import { formatCents } from "@/lib/money";
import {
  atendimentoDaConversa,
  esperandoResposta,
  ordenarConversas,
  ordenarNegocios,
  resumoDaFicha,
  type ConversaDaFicha,
  type NegocioDaFicha,
} from "@/lib/nautilus/ficha";
import {
  ArrowRight,
  ChatsCircle,
  ClockCounterClockwise,
  Kanban,
  ListChecks,
  Megaphone,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

type Icone = ComponentType<{ size?: number; weight?: "duotone"; "aria-hidden"?: boolean; className?: string }>;

function useConversasDoCliente(contactId: string) {
  return useQuery({
    queryKey: ["ficha", "conversas", contactId],
    queryFn: async () =>
      (await apiClient.get<{ data: ConversaDaFicha[] }>(`/api/v1/conversations?contact_id=${contactId}&limit=50`)).data,
  });
}

function useNegociosDoCliente(contactId: string) {
  return useQuery({
    queryKey: ["ficha", "negocios", contactId],
    queryFn: async () =>
      (await apiClient.get<{ data: { negocios: NegocioDaFicha[] } }>(`/api/v1/contacts/${contactId}/negocios`)).data
        .negocios,
  });
}

function SecaoDaFicha({
  id,
  titulo,
  icone: IconeDaSecao,
  total,
  acao,
  children,
}: {
  id: string;
  titulo: string;
  icone: Icone;
  total?: number;
  acao?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="p-4" data-secao-da-ficha={id}>
      <div className="mb-3 flex items-center gap-2">
        <IconeDaSecao size={18} weight="duotone" className="shrink-0 text-muted-foreground" aria-hidden />
        <h2 id={`${id}-titulo`} className="text-base font-semibold">
          {titulo}
        </h2>
        {total !== undefined && total > 0 && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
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
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function Falhou() {
  const t = useT();
  return <p className="text-sm text-error-fg">{t("Não foi possível carregar. Atualize a página.")}</p>;
}

function Carregando() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

function Quadro({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string | null }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{valor}</p>
      {detalhe && <p className="mt-0.5 truncate text-xs text-muted-foreground">{detalhe}</p>}
    </div>
  );
}

const ALVO = "flex min-h-11 items-center gap-3 rounded-md px-3 py-2 transition-colors hover:bg-muted";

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
        />
        <Quadro rotulo={t("Tarefas abertas")} valor={String(resumo.tarefasAbertas)} />
        <Quadro
          rotulo={t("Última mensagem")}
          valor={resumo.ultimaMensagemEm ? format(new Date(resumo.ultimaMensagemEm), "dd/MM", { locale }) : "—"}
          detalhe={resumo.ultimaMensagemEm ? format(new Date(resumo.ultimaMensagemEm), "HH:mm", { locale }) : null}
        />
      </div>

      {/* No celular a ordem é: conversas, negócios, tarefas, dados, linha do tempo
          (a linha do tempo é longa e enterraria os dados). No desktop os dados
          ficam na coluna ao lado, ocupando as duas linhas. */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0 space-y-4 lg:col-start-1">
          <SecaoDaFicha id="conversas" titulo={t("Conversas")} icone={ChatsCircle} total={listaDeConversas.length}>
            {conversas.isLoading ? (
              <Carregando />
            ) : conversas.isError ? (
              <Falhou />
            ) : listaDeConversas.length === 0 ? (
              <Vazio>{t("Nenhuma conversa com este cliente ainda.")}</Vazio>
            ) : (
              <ul className="-mx-3 divide-y divide-border">
                {listaDeConversas.map((c) => {
                  const canal = rotuloDoCanalDaConversa(c.channel_sessions, t);
                  const espera = esperandoResposta(c);
                  return (
                    <li key={c.id}>
                      <Link href={`/app/inbox?id=${c.id}`} className={cn(ALVO, "group")}>
                        <ChannelLogo channel={c.channel_sessions ?? null} size={20} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                            <span>{atendimentoDaConversa(c, t)}</span>
                            {canal && <span className="text-xs font-normal text-muted-foreground">{canal}</span>}
                            {espera && <Badge variant="warning">{t("Esperando resposta")}</Badge>}
                          </span>
                          {c.last_message_preview && (
                            <span className="block truncate text-sm text-muted-foreground">{c.last_message_preview}</span>
                          )}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {c.last_message_at ? quando(c.last_message_at) : ""}
                        </span>
                        {c.unread_count_for_assignee > 0 && (
                          <span
                            className="shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-primary-foreground"
                            aria-label={`${c.unread_count_for_assignee} ${t("sem ler")}`}
                          >
                            {c.unread_count_for_assignee}
                          </span>
                        )}
                        <ArrowRight
                          size={14}
                          className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          aria-hidden
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </SecaoDaFicha>

          <SecaoDaFicha id="negocios" titulo={t("Negócios")} icone={Kanban} total={listaDeNegocios.length}>
            {negocios.isLoading ? (
              <Carregando />
            ) : negocios.isError ? (
              <Falhou />
            ) : listaDeNegocios.length === 0 ? (
              <Vazio>{t("Nenhum negócio com este cliente.")}</Vazio>
            ) : (
              <ul className="-mx-3 divide-y divide-border">
                {listaDeNegocios.map((n) => (
                  <li key={n.id}>
                    <Link href={`/app/leads/${n.id}`} className={ALVO}>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                          <span className="break-words">{n.title}</span>
                          {n.status === "won" && <Badge variant="success">{t("Ganho")}</Badge>}
                          {n.status === "lost" && <Badge variant="secondary">{t("Perdido")}</Badge>}
                          {n.relacionado && <Badge variant="outline">{t("Outro número")}</Badge>}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {[n.funil, n.etapa].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm tabular-nums">
                        {n.value_cents ? formatCents(n.value_cents, n.currency ?? "BRL") : t("Sem valor")}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SecaoDaFicha>

          <SecaoDaFicha id="origem" titulo={t("Origem")} icone={Megaphone}>
            <OrigemDaFicha contactId={contactId} />
          </SecaoDaFicha>

          <SecaoDaFicha
            id="tarefas"
            titulo={t("Tarefas abertas")}
            icone={ListChecks}
            total={tarefas.tarefas.length}
            acao={
              <Link href="/app/tasks" className="text-sm font-medium text-primary hover:underline">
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
                  <li key={tarefa.id} className="flex min-h-11 items-center gap-3 py-2">
                    <span className="min-w-0 flex-1 text-sm">{tarefa.title}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {tarefa.due_date ? quando(tarefa.due_date) : t("Sem prazo")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </SecaoDaFicha>

        </div>

        <aside
          className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1"
          aria-label={t("Dados do cliente")}
        >
          {lateral}
        </aside>

        <div className="min-w-0 lg:col-start-1">
          <SecaoDaFicha id="linha-do-tempo" titulo={t("Linha do tempo")} icone={ClockCounterClockwise}>
            <TimelineView contactId={contactId} />
          </SecaoDaFicha>
        </div>
      </div>
    </div>
  );
}
