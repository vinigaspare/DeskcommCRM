"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { formatDistanceToNowStrict } from "date-fns";

import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useAgentInbox,
  useResolveAllInboxItems,
  useUpdateInboxItem,
  type AgentInboxItem,
} from "@/hooks/ai/useAgentInbox";
import { kindLabel, SEVERITY_LABEL, type AgentInboxSeverity } from "@/lib/ai/agent-inbox-copy";
import { linkDePagamentoSeguro } from "@/lib/cobranca/link";
import { Bell, Check, Checks } from "@/lib/ui/icons";
import { useT } from "@/hooks/i18n/useT";
import { ApiError } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const SEVERITY_VARIANT: Record<AgentInboxSeverity, "info" | "warning" | "error"> = {
  info: "info",
  warn: "warning",
  critical: "error",
};

/** O ponto de cor ao lado do aviso: a gravidade lida antes do texto. */
const PONTO_DA_GRAVIDADE: Record<AgentInboxSeverity, string> = {
  info: "bg-neutral-400",
  warn: "bg-warning",
  critical: "bg-error",
};

type Filtro = "todos" | AgentInboxSeverity;

const FILTROS: readonly Filtro[] = ["todos", "critical", "warn", "info"];

const ROTULO_DO_FILTRO = {
  todos: "Todos",
  critical: "Críticos",
  warn: "Atenção",
  info: "Informativos",
} as const;

/** "Crítico", e não "crítico": todo selo da casa começa em maiúscula. */
function comMaiuscula(texto: string): string {
  return texto.charAt(0).toLocaleUpperCase() + texto.slice(1);
}

export function AgentInboxList({
  canResolve,
  depois,
}: {
  canResolve: boolean;
  /**
   * O que vem embaixo da lista (o cartão do lembrete de caso parado). Só entra
   * quando a lista chegou: embaixo de um esqueleto de altura fixa ele era
   * empurrado pela lista de verdade, o salto de tela medido no celular.
   */
  depois?: ReactNode;
}) {
  const t = useT();
  const [tab, setTab] = useState<"open" | "resolved">("open");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const {
    data: cachedData,
    error,
    isLoading,
    isError,
    refetch,
    isFetching,
    podeConsultar,
  } = useAgentInbox(tab);
  const acessoNegado = error instanceof ApiError && (error.status === 401 || error.status === 403);
  const data = acessoNegado ? undefined : cachedData;
  const update = useUpdateInboxItem();
  const resolveAll = useResolveAllInboxItems();

  /*
   * QUEM NÃO ALCANÇA A CENTRAL NÃO LÊ "NENHUM AVISO EM ABERTO" (issue #3147).
   *
   * A Central exige o papel `agent` (PAPEL_MINIMO_DA_CENTRAL, o mesmo que as três
   * rotas passam a `requireRole`). Para um `viewer` a consulta fica DESABILITADA
   * (`enabled`) e a API responderia 403 — então a tela não tinha dado nenhum e
   * caía no estado vazio, imprimindo uma frase FALSA: existem avisos abertos, o
   * papel é que não os alcança. A segurança estava certa; a frase é que mentia.
   *
   * O gate é `podeConsultar` — o MESMO booleano que desabilita a consulta, vindo
   * do hook —, e não uma segunda leitura de papel: duas fontes poderiam discordar
   * e a discordância recria o defeito. Ele é equivalente a PAPEL_MINIMO_DA_CENTRAL
   * porque `ai.inbox.view` mapeia para `agent` (ACTION_MIN_ROLE, AuthProvider).
   *
   * Sem as abas junto: as duas mostrariam a mesma frase (não há lista a alternar,
   * a leitura está desabilitada) e um controle que não controla nada é a mesma
   * família do defeito — a tela oferecendo o que ela não faz.
   */
  if (!podeConsultar) {
    return (
      <>
        <Card>
          <EmptyState
            icon={Bell}
            headline={t("Os avisos são para quem atende")}
            subcopy={t(
              "Os avisos são pedidos da IA para as pessoas que atendem. Se precisar deles, peça a quem administra para revisar seu acesso.",
            )}
          />
        </Card>
        {depois}
      </>
    );
  }

  const itens = data?.items ?? [];
  const quantos: Record<Filtro, number> = {
    todos: itens.length,
    critical: itens.filter((i) => i.severity === "critical").length,
    warn: itens.filter((i) => i.severity === "warn").length,
    info: itens.filter((i) => i.severity === "info").length,
  };
  // Um filtro que ficou sem aviso (o último foi resolvido) volta para "Todos":
  // a tela nunca fica vazia com aviso aberto em outra gravidade.
  const filtroEmUso: Filtro = quantos[filtro] > 0 ? filtro : "todos";
  const visiveis =
    filtroEmUso === "todos" ? itens : itens.filter((i) => i.severity === filtroEmUso);
  // A lista vem com teto. O número ao lado do filtro só aparece quando a tela
  // tem TODOS os abertos: contagem de uma parte passaria por contagem do todo.
  const contagemCompleta = tab === "open" && !!data && itens.length >= data.open_count;
  const podeResolverTodos = canResolve && tab === "open" && itens.length > 0;
  /*
   * O botão do lote nasce junto com a tela, desligado enquanto a lista carrega:
   * montado só quando a lista chegava, ele aparecia tarde no cabeçalho e
   * empurrava o "Aviso no WhatsApp" 52px para o lado (o salto medido no
   * celular). Lista vazia não tem lote a resolver: o lugar fica guardado, mas o
   * botão sai da vista e do leitor de tela.
   */
  const loteNoCabecalho = canResolve && tab === "open";
  const loteSemAviso = !isLoading && itens.length === 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {loteNoCabecalho ? (
        <NoCabecalho>
          {/* Contorno, e não cheio: resolver em lote não é a ação principal da
              tela, e o azul cheio já mora no destino de cada aviso. */}
          <Button
            variant="outline"
            className="max-md:size-11 max-md:px-0"
            disabled={!podeResolverTodos || resolveAll.isPending}
            aria-hidden={loteSemAviso || undefined}
            tabIndex={loteSemAviso ? -1 : undefined}
            style={loteSemAviso ? { visibility: "hidden" } : undefined}
            onClick={() => resolveAll.mutate()}
          >
            <Checks size={18} aria-hidden />
            <span className="max-md:sr-only">{t("Marcar todos resolvidos")}</span>
          </Button>
        </NoCabecalho>
      ) : null}

      {/* Uma linha só, que rola para o lado no celular: quebrando em duas, a
          gravidade aparecia depois da lista chegar e empurrava a tela para baixo. */}
      <div className="flex [scrollbar-width:none] items-center gap-2 overflow-x-auto max-md:-mx-4 max-md:px-4 [&>*]:shrink-0">
        <Tabs value={tab} onValueChange={(v) => setTab(v as "open" | "resolved")}>
          {/* A altura do trilho da gravidade ao lado (mesmo respiro no computador). */}
          <TabsList className="lg:h-auto lg:p-0.5">
            <TabsTrigger value="open">
              {t("Abertos")}
              {/* A contagem guarda o lugar enquanto carrega: sem isto a aba ao lado
                  andava quando o número chegava (salto medido na auditoria). */}
              {/* Contador em pílula, não entre parênteses (desenho). */}
              <span
                className={cn(
                  "ml-1.5 rounded-full bg-accent-50 px-1.5 text-xs font-semibold text-accent-700 tabular-nums",
                  !data && "invisible",
                )}
                aria-hidden={data ? undefined : true}
              >
                {data?.open_count ?? 0}
              </span>
            </TabsTrigger>
            <TabsTrigger value="resolved">{t("Resolvidos")}</TabsTrigger>
          </TabsList>
          {/* As abas só filtram a lista de baixo. Os painéis vazios existem para o `aria-controls` de cada aba apontar para um elemento de verdade. */}
          <TabsContent value="open" forceMount hidden />
          <TabsContent value="resolved" forceMount hidden />
        </Tabs>
        {itens.length > 0 ? (
          <ControleSegmentado
            rotulo={t("Gravidade")}
            valor={filtroEmUso}
            onMudar={setFiltro}
            // A gravidade sem aviso some em vez de ficar cinza sem motivo. O
            // contador é a mesma pílula clara do "Abertos" ao lado: um desenho só.
            opcoes={FILTROS.filter((f) => f === "todos" || quantos[f] > 0).map((f) => ({
              id: f,
              rotulo: (
                <>
                  {t(ROTULO_DO_FILTRO[f])}
                  {contagemCompleta && f !== "todos" ? (
                    <span className="rounded-full bg-accent-50 px-1.5 text-xs font-semibold text-accent-700 tabular-nums">
                      {quantos[f]}
                    </span>
                  ) : null}
                </>
              ),
            }))}
          />
        ) : null}
      </div>

      {isError ? (
        <Card role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm">
          <p className="min-w-0 flex-1">
            {t(
              acessoNegado
                ? "Seu acesso aos avisos não está disponível. Confira sua sessão e tente novamente."
                : data
                  ? "Não foi possível atualizar os avisos. A lista abaixo pode estar desatualizada."
                  : "Não foi possível carregar os avisos. Tente novamente.",
            )}
          </p>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
            {t("Tentar novamente")}
          </Button>
        </Card>
      ) : null}
      {update.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("Não foi possível atualizar este aviso. Tente novamente.")}
        </p>
      ) : null}
      {/* O lote pode falhar depois de resolver PARTE dos avisos: a mensagem manda
          conferir a lista em vez de afirmar que nada mudou. Sem isto o clique em
          "Marcar todos resolvidos" não deixaria rastro nenhum quando errasse. */}
      {resolveAll.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("Não foi possível resolver todos os avisos. Confira a lista e tente novamente.")}
        </p>
      ) : null}

      {isLoading ? (
        // Três linhas na altura de um aviso: a lista não pula quando chega.
        <ul aria-busy className="flex flex-col gap-2">
          <li className="ds-esqueleto h-[92px] rounded-xl" />
          <li className="ds-esqueleto h-[92px] rounded-xl" />
          <li className="ds-esqueleto h-[92px] rounded-xl" />
          {/* Quatro linhas: a altura do estado vazio, que é o caso mais comum. Com
              três, o cartão de baixo era empurrado quando a lista chegava. */}
          <li className="ds-esqueleto h-[92px] rounded-xl" />
        </ul>
      ) : isError && !data ? null : !data || data.items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Bell}
            headline={tab === "open" ? t("Nenhum aviso em aberto") : t("Nenhum aviso resolvido")}
            subcopy={
              tab === "open"
                ? t("Quando a IA precisar de você, o aviso aparece aqui.")
                : t("Avisos que você marcar como resolvidos ficam aqui.")
            }
          />
        </Card>
      ) : (
        <>
          {tab === "open" ? (
            <p className="-mb-2 text-xs text-muted-foreground">
              {t("Os mais graves primeiro; entre iguais, os mais recentes.")}
            </p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {visiveis.map((item) => (
              <InboxRow
                key={item.id}
                item={item}
                canResolve={canResolve}
                pending={update.isPending}
                onToggle={(status) => update.mutate({ id: item.id, status })}
              />
            ))}
          </ul>
        </>
      )}
      {isLoading ? null : depois}
    </div>
  );
}

function InboxRow({
  item,
  canResolve,
  pending,
  onToggle,
}: {
  item: AgentInboxItem;
  canResolve: boolean;
  pending: boolean;
  onToggle: (status: "open" | "resolved") => void;
}) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const when = formatDistanceToNowStrict(new Date(item.created_at), {
    addSuffix: true,
    locale: localeDaData,
  });
  const pagamento = linkDePagamentoSeguro(item.link_de_pagamento);
  const tipo = kindLabel(item.kind, t);
  return (
    <li
      className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl bg-surface p-4 shadow-sm"
      data-testid="inbox-item"
    >
      <span
        aria-hidden
        className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", PONTO_DA_GRAVIDADE[item.severity])}
      />
      <div className="min-w-0 flex-1 basis-56 break-words">
        {/* TÍTULO E CORPO SAEM COMO VIERAM — nunca por t().
            São LINHAS de `agent_inbox_items`, escritas pelo runtime no momento do
            evento e recheadas com dado de gente: nome do cliente, número, motivo do
            handoff, o que o operador cadastrou. É a mesma regra que já vale para nome
            de funil, rótulo de etapa e conteúdo de mensagem — e a mesma que o PR #600
            aplicou à Agenda. Passar isso pelo dicionário não traduz nada (a chave é a
            frase inteira, que nunca casa) e, quando casa, troca a palavra que a pessoa
            cadastrou por outra que ela não sabe procurar.
            O que continua traduzido é o que é NOSSO: severidade, rótulo do kind,
            orientação e rótulo do destino. */}
        <p className="text-[15px] leading-snug font-semibold lg:text-sm">{item.title}</p>
        {/* O tipo só quando diz algo a mais: igual ao título, repetia a linha de cima. */}
        <p className="text-xs text-muted-foreground">
          {tipo === item.title ? when : `${tipo} · ${when}`}
        </p>
        {item.body ? <p className="mt-1 text-sm text-muted-foreground">{item.body}</p> : null}
        {item.destination.orientacao ? (
          <p className="mt-2 text-xs text-muted-foreground">{t(item.destination.orientacao)}</p>
        ) : null}
      </div>
      <Badge
        variant={SEVERITY_VARIANT[item.severity]}
        className="mt-0.5 shrink-0 whitespace-nowrap"
      >
        {comMaiuscula(t(SEVERITY_LABEL[item.severity]))}
      </Badge>
      {/* Largura fixa no computador: os selos de gravidade ficam numa coluna só,
          em vez de andar com a largura dos botões de cada aviso. */}
      <div className="flex basis-full flex-wrap items-center gap-2 pl-[22px] md:w-[19rem] md:shrink-0 md:basis-auto md:justify-end md:pl-0">
        {item.destination.estado === "disponivel" ? (
          <Button
            asChild
            size="sm"
            // Secundário: com um azul cheio por aviso a tela tinha seis disputando.
            // O "Pagar agora" segue cheio, que é o dinheiro entrando.
            variant={pagamento ? "outline" : "secondary"}
            className="h-auto min-h-11 py-1.5 text-left whitespace-normal max-md:min-h-11 lg:min-h-8"
          >
            <Link href={item.destination.href}>{t(item.destination.rotulo)}</Link>
          </Button>
        ) : null}
        {pagamento ? (
          <Button asChild size="sm">
            <a href={pagamento} target="_blank" rel="noopener noreferrer">
              {t("Pagar agora")}
            </a>
          </Button>
        ) : null}
        {canResolve ? (
          item.status === "resolved" ? (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => onToggle("open")}>
              {t("Reabrir")}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => onToggle("resolved")}
            >
              <Check size={14} aria-hidden />
              {t("Marcar resolvido")}
            </Button>
          )
        ) : null}
      </div>
    </li>
  );
}
