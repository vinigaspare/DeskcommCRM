"use client";
import { useSearchParams } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAiUsage, type AiUsageFilters } from "@/hooks/ai/useAiUsage";
import { UsageFilters, type UsageFiltersAgent } from "@/components/ai/UsageFilters";
import { UsageChart } from "@/components/ai/UsageChart";
import { formatCentsUSD } from "@/lib/money";
import { useT } from "@/hooks/i18n/useT";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { BarraDeProgresso } from "@/components/ui/progresso";
import { PONTO_POR_ID } from "@/lib/ai/pontos/registro";
import { ArrowsClockwise, Clock, CurrencyDollar, Robot, Sparkle, UsersThree } from "@/lib/ui/icons";

interface Props {
  agents: UsageFiltersAgent[];
  initial: {
    agent_id?: string;
    invocation_kind?: string;
    from?: string;
    to?: string;
  };
}

/** Custo por turno costuma ficar abaixo de um centavo: duas casas mostrariam US$ 0,00. */
function formatCentsUSDFino(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 4,
  });
}

/**
 * A altura mínima vale para o cartão carregando e para o cartão com número: a
 * linha de apoio chega depois, e sem a reserva a grade pula quando ela entra.
 */
const ALTURA_DO_CARTAO = "min-h-[152px]";

function ChartSkeletons() {
  return (
    <div className="grid gap-4 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: 4 }).map((_, i) => (
        <Card key={i} className={i === 0 ? "p-4 sm:p-5 lg:col-span-3" : "p-4 sm:p-5"}>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-4 h-[200px] w-full" />
        </Card>
      ))}
    </div>
  );
}

export function UsageDashboardClient({ agents, initial }: Props) {
  const t = useT();
  const searchParams = useSearchParams();

  const filters: AiUsageFilters = {
    agent_id: searchParams.get("agent_id") ?? undefined,
    invocation_kind: searchParams.get("invocation_kind") ?? undefined,
    from: searchParams.get("from") ?? undefined,
    to: searchParams.get("to") ?? undefined,
  };

  const q = useAiUsage(filters);
  // As opções de "Tipo de uso" vêm da mesma consulta SEM o filtro de tipo: o
  // `by_kind` da consulta filtrada só tem o tipo escolhido, e a lista encolheria
  // para ele. Sem filtro de tipo a chave é a mesma e o react-query não repete a ida.
  const semTipo = useAiUsage({ ...filters, invocation_kind: undefined });
  const kinds = Object.keys(semTipo.data?.by_kind ?? {});

  const carregando = q.isLoading || !q.data;
  const totais = q.data?.totals;
  const numero = (n: number, casas = 0) => n.toLocaleString("pt-BR", { maximumFractionDigits: casas });
  const tipos = Object.entries(q.data?.by_kind ?? {}).sort((a, b) => b[1] - a[1]);
  const maiorTipo = tipos[0]?.[1] ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <UsageFilters agents={agents} kinds={kinds} initial={initial} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy={carregando || undefined}>
        <CartaoDeNumero
          className={ALTURA_DO_CARTAO}
          rotulo={t("Custo no período")}
          icone={CurrencyDollar}
          carregando={carregando}
          // DÓLAR: é a mesma moeda do cartão de orçamento logo acima.
          valor={totais ? formatCentsUSD(totais.cost_cents) : ""}
        />
        {/*
          Conta linhas de `llm_calls`, que são CHAMADAS ao modelo. Um turno do
          agente faz várias (ferramentas, classificadores), então este número
          não é volume de atendimento. Os turnos têm o cartão ao lado.
        */}
        <CartaoDeNumero
          className={ALTURA_DO_CARTAO}
          rotulo={t("Chamadas de IA")}
          icone={Sparkle}
          carregando={carregando}
          valor={totais ? numero(totais.invocations) : ""}
          apoio={t("cada resposta do agente pode fazer várias")}
        />
        {/*
          Turno = um job distinto com chamada `agent_turn` que deu certo, e o
          custo dele é o do job inteiro mesmo com filtro. `llm_calls.job_id`
          vira null quando a poda da fila apaga o job, então o turno antigo
          deixa de contar: o apoio diz isso em vez de esconder.
        */}
        <CartaoDeNumero
          className={ALTURA_DO_CARTAO}
          rotulo={t("Turnos do agente")}
          icone={Robot}
          carregando={carregando}
          valor={totais ? numero(totais.agent_turns) : ""}
          apoio={
            !totais
              ? undefined
              : totais.avg_cost_per_turn_cents === null
                ? t("sem turnos no período")
                : `${t("custo médio por turno:")} ${formatCentsUSDFino(totais.avg_cost_per_turn_cents)} · ${t("conta só os turnos que a fila ainda guarda (padrão: 90 dias)")}`
          }
        />
        <CartaoDeNumero
          className={ALTURA_DO_CARTAO}
          rotulo={t("Taxa de cache")}
          icone={ArrowsClockwise}
          carregando={carregando}
          valor={totais ? `${numero(totais.cache_hit_rate * 100, 1)}%` : ""}
          apoio={t("do texto enviado à IA veio do cache, que custa bem menos")}
        />
        <CartaoDeNumero
          className={ALTURA_DO_CARTAO}
          rotulo={t("Passaram para uma pessoa")}
          icone={UsersThree}
          carregando={carregando}
          valor={totais ? `${(totais.handoff_rate * 100).toFixed(2)}%` : ""}
          apoio={t("quanto mais alto, mais a IA precisou de ajuda")}
        />
        {/*
          "p95" quer dizer: em 95 das 100 chamadas o tempo foi ATÉ isso. É a
          medida honesta (a média esconde os casos ruins), mas o rótulo não
          pode ser a sigla. E é o tempo de UMA chamada ao modelo: um turno do
          agente encadeia várias, então isto não é o tempo que o cliente
          esperou pela resposta.
        */}
        <CartaoDeNumero
          className={ALTURA_DO_CARTAO}
          rotulo={t("Tempo de uma chamada à IA")}
          icone={Clock}
          carregando={carregando}
          valor={totais ? `${numero(totais.p95_latency_ms / 1000, 1)} s` : ""}
          apoio={
            totais
              ? `${t("a maioria responde em")} ${numero(totais.p50_latency_ms / 1000, 1)} s; ${t("este é o pior caso comum")}`
              : undefined
          }
        />
      </div>

      {carregando || !q.data ? <ChartSkeletons /> : <UsageChart payload={q.data} />}

      {/*
        O que a rota de uso já devolve por tipo é a CONTAGEM de chamadas, não o
        custo. Por isso o bloco conta chamadas e não fala em dinheiro. Fica por
        último para não empurrar os gráficos quando chega.
      */}
      {tipos.length > 0 ? (
        <Card className="p-4 sm:p-5" data-testid="chamadas-por-tipo">
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Chamadas por tipo de uso")}</h3>
          <ul className="mt-3 flex flex-col gap-3">
            {tipos.map(([tipo, chamadas]) => {
              const ponto = PONTO_POR_ID.get(tipo);
              const rotulo = ponto ? t(ponto.rotulo) : tipo;
              return (
                <li
                  key={tipo}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_5rem]"
                >
                  <span className="truncate text-[15px] font-medium text-foreground">{rotulo}</span>
                  <BarraDeProgresso
                    className="max-sm:order-last max-sm:col-span-2"
                    valor={chamadas}
                    maximo={maiorTipo}
                    rotulo={rotulo}
                  />
                  <span className="text-right text-[15px] tabular-nums text-foreground">{numero(chamadas)}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
