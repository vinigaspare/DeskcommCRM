"use client";

import { useT } from "@/hooks/i18n/useT";
import { useState } from "react";

import { useAttendantMetrics, type AttendantMetric } from "@/hooks/metrics/useAttendantMetrics";
import { EmptyState } from "@/components/empty/EmptyState";
import { Skeleton } from "@/components/ui/skeleton";
import { formatarDuracao } from "@/lib/metrics/canais";
import { WarningOctagon } from "@/lib/ui/icons";
import { AtritoPanel } from "./AtritoPanel";
import { CanaisPanel } from "./CanaisPanel";
import { CsatPanel } from "./CsatPanel";
import { MetaDoMesPanel, type EstadoDaMeta } from "./MetaDoMesPanel";
import { PerdasPanel } from "./PerdasPanel";
import { PrevisaoPanel } from "./PrevisaoPanel";
import { SeriePanel } from "./SeriePanel";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { useMetasDoMes } from "@/hooks/metrics/useMetasDoMes";
import { janelaDoMes, mesLocal } from "@/lib/metas/periodo";
import { useTeamMembers } from "@/hooks/team/useTeamMembers";
import { Card } from "@/components/ui/card";
import { BarraDeProgresso } from "@/components/ui/progresso";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ALL = "__all__";

/**
 * Célula de número que, no celular, vira "Rótulo valor" dentro do cartão: o
 * cabeçalho some abaixo de `md` e o rótulo vem do `data-rotulo` da própria
 * célula. Só classes `max-md:` — no computador é a tabela de sempre.
 */
const CELULA_DE_NUMERO =
  "text-right tabular-nums max-md:p-0 max-md:text-left max-md:before:mr-1 max-md:before:text-muted-foreground max-md:before:content-[attr(data-rotulo)]";

function attendantLabel(a: AttendantMetric, t: (texto: string) => string): string {
  return a.name ?? a.email ?? `${t("Atendente")} ${a.user_id.slice(0, 8)}`;
}

interface Props {
  canCompare: boolean;
  currentUserId: string;
}

export function MetricsClient({ canCompare, currentUserId }: Props) {
  const t = useT();
  const [owner, setOwner] = useState<string>(ALL);
  const selectedOwner = owner === ALL ? null : owner;
  const { data, isLoading, isError, refetch } = useAttendantMetrics(selectedOwner);
  // Opções do filtro: só manager+ (a rota /team é manager+). Agent nem vê o filtro.
  const team = useTeamMembers({ enabled: canCompare });

  // A meta é MENSAL e a janela é o mês corrente de quem está olhando a tela
  // (o mês é o dele, não um instante UTC — ver `lib/metas/periodo.ts`). Fixada
  // uma vez por montagem: remontar a cada render refaria o pedido sem mudança
  // nenhuma de dado.
  const [janelaDaMeta] = useState(() => janelaDoMes(mesLocal()));
  const metasDoMes = useMetasDoMes(janelaDaMeta);
  const estadoDaMeta: EstadoDaMeta = metasDoMes.isLoading
    ? "carregando"
    : metasDoMes.isError || !metasDoMes.data
      ? "erro"
      : metasDoMes.data.data.motivo === "sem_meta"
        ? "vazio"
        : "ok";

  // O filtro de atendente mora no cabeçalho da casca, ao lado das abas no
  // computador e ao lado do título no celular (estreito, cortando o nome com
  // reticências). Antes, no celular, ele ocupava uma linha inteira de largura
  // total acima da meta. Pílula sem contorno, como os secundários da base E.
  const filtroDeAtendente = (classeDoGatilho: string) => (
    <Select value={owner} onValueChange={setOwner}>
      <SelectTrigger className={classeDoGatilho} aria-label={t("Atendente")}>
        {/* No celular, "Equipe" no lugar de "Todos os atendentes", que cortava
            em "Todos os atende…" na pílula estreita do cabeçalho. */}
        <SelectValue placeholder={t("Todos os atendentes")}>
          {owner === ALL ? (
            <>
              <span className="md:hidden">{t("Equipe")}</span>
              <span className="max-md:hidden">{t("Todos os atendentes")}</span>
            </>
          ) : undefined}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{t("Todos os atendentes")}</SelectItem>
        {(team.data?.data ?? [])
          .filter((m) => m.role !== "viewer")
          .map((m) => (
            <SelectItem key={m.user_id} value={m.user_id}>
              {m.full_name ?? m.email ?? m.user_id.slice(0, 8)}
              {m.user_id === currentUserId ? ` ${t("(você)")}` : ""}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
  const barraDoFiltro = canCompare ? (
    <NoCabecalho>
      {filtroDeAtendente(
        "ds-botao-secundario h-11 w-40 gap-2 rounded-full border-0 px-4 text-[15px] md:w-56 lg:h-9 lg:text-sm",
      )}
    </NoCabecalho>
  ) : null;

  // ─── CARREGANDO: a SILHUETA da tela, não a palavra "Carregando…" ──────────
  //
  // Esqueleto com a forma certa faz a espera parecer continuação. As faixas
  // abaixo são as seções reais, na mesma grade e com a altura do que vai
  // chegar: a meta ao lado dos ganhos, os quatro cartões de custo, o funil e a
  // tabela por atendente. Esqueleto menor que o conteúdo faz a tela pular.
  if (isLoading) {
    return (
      <div
        className="flex flex-col gap-4"
        aria-busy="true"
        aria-label={t("Carregando o desempenho")}
      >
        {barraDoFiltro}
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-[420px] w-full rounded-xl lg:col-span-2" />
        </div>
        <Skeleton className="h-28 w-full rounded-xl" />
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[420px] w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  // ─── ERRO: diz o que houve e oferece saída ────────────────────────────────
  //
  // Era `<p class="text-destructive">Erro ao carregar métricas.</p>` — uma frase
  // vermelha solta no alto de uma tela em branco, sem ícone, sem explicação e
  // sem nada para clicar. Visto na captura de 360px: a tela inteira era o
  // título, a descrição e aquela linha.
  //
  // O `EmptyState` da casa é o mesmo componente que as telas vazias usam, então
  // a tela de erro passa a ter a mesma forma das outras — e um "Tentar de novo"
  // que de fato refaz a consulta, em vez de pedir F5.
  if (isError || !data) {
    return (
      <EmptyState
        icon={WarningOctagon}
        headline="Não consegui carregar o desempenho"
        subcopy="Pode ser uma falha de rede, ou este painel pode não estar incluído no plano da sua empresa."
        primary={{ label: t("Tentar de novo"), onClick: () => void refetch() }}
      />
    );
  }

  const metrics = data.data;
  const funnelTotal = metrics.funnel.reduce((acc, s) => acc + s.count, 0);
  const maxCount = Math.max(1, ...metrics.funnel.map((s) => s.count));

  return (
    <div className="flex flex-col gap-4">
      {barraDoFiltro}

      {/* A meta do mês (issue #3025, fatia 1) no topo: é o ALVO. O denominador
          é da empresa (não do atendente filtrado), então este painel não segue
          o filtro — o alvo é um só, e o realizado é o que a empresa fechou.
          `canCompare` (manager+) abre a porta do cadastro, a mesma régua da
          action. Ao lado, os ganhos no tempo: é o gráfico que o sistema tem.
          Projeção e "resumo da IA" não entram: nenhuma rota devolve. */}
      {/* `items-start`: a meta fica com a altura dela, em vez de esticar até a
          altura do gráfico e deixar a metade de baixo vazia. */}
      {/* No celular a grade some (`contents`) e o gráfico desce para o fim da
          tela (`order-1`): o desenho do celular abre na meta e nos números. */}
      <div className="grid items-start gap-4 max-lg:contents lg:grid-cols-3">
        <MetaDoMesPanel
          estado={estadoDaMeta}
          periodo={metasDoMes.data?.data.periodo ?? null}
          metas={metasDoMes.data?.data.metas ?? []}
          podeConfigurar={canCompare}
        />
        <SeriePanel className="min-w-0 max-lg:order-1 lg:col-span-2" />
      </div>

      {/* Os cartões de custo (doutrina §3.6): o número do sistema inteiro, ao
          qual as métricas de área se subordinam. Não filtra por atendente —
          atrito é propriedade do sistema, e quebrá-lo por pessoa convida a
          otimização local que degrada o todo. */}
      <AtritoPanel podeEditarRegua={canCompare} />

      {/* O funil: quantos negócios abertos há em cada etapa. As barras medem
          contra a etapa mais cheia. Conversão e tempo entre etapas não entram:
          a rota não devolve. */}
      <Card>
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          <div>
            <h3 className="ds-titulo-de-cartao text-foreground">
              {t("Funil")} {selectedOwner ? t("do atendente") : ""}
            </h3>
            <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
              <span className="tabular-nums">{funnelTotal}</span>{" "}
              {funnelTotal === 1 ? t("aberto") : t("abertos")}
            </p>
          </div>
          {metrics.funnel.length === 0 ? (
            <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
              {t("Nenhuma etapa configurada.")}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {metrics.funnel.map((s) => (
                <li key={s.stage_id} className="flex items-center gap-3">
                  <span className="w-28 shrink-0 truncate text-[15px] text-foreground md:w-44 lg:text-sm">
                    {s.stage_name}
                  </span>
                  <BarraDeProgresso
                    valor={s.count}
                    maximo={maxCount}
                    rotulo={s.stage_name}
                    className="min-w-0 flex-1"
                  />
                  <span className="w-10 shrink-0 text-right text-[15px] font-semibold text-foreground tabular-nums lg:text-sm">
                    {s.count}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      <Card>
        <div className="flex flex-col gap-3 p-4 sm:p-5">
          <h3 className="ds-titulo-de-cartao text-foreground">
            {canCompare ? t("Performance por atendente") : t("Sua performance")}
          </h3>
          {metrics.attendants.length === 0 ? (
            <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
              {t("Sem atividade no período (ganhos/perdidos, conversas ou respostas).")}
            </p>
          ) : (
            <Table className="max-md:block">
              <TableHeader className="max-md:hidden">
                <TableRow>
                  <TableHead>{t("Atendente")}</TableHead>
                  <TableHead numerico>{t("Ganhos")}</TableHead>
                  <TableHead numerico>{t("Perdidos")}</TableHead>
                  <TableHead numerico>{t("Conversas")}</TableHead>
                  <TableHead numerico>{t("1ª resposta (média / mediana)")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:block">
                {metrics.attendants.map((a) => (
                  <TableRow
                    key={a.user_id}
                    className="max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:py-2"
                  >
                    <TableCell className="font-medium max-md:col-span-2 max-md:p-0">
                      {attendantLabel(a, t)}
                      {a.user_id === currentUserId ? (
                        <span className="text-muted-foreground"> {t("(você)")}</span>
                      ) : null}
                    </TableCell>
                    <TableCell data-rotulo={t("Ganhos")} className={CELULA_DE_NUMERO}>
                      {a.won}
                    </TableCell>
                    <TableCell data-rotulo={t("Perdidos")} className={CELULA_DE_NUMERO}>
                      {a.lost}
                    </TableCell>
                    <TableCell data-rotulo={t("Conversas")} className={CELULA_DE_NUMERO}>
                      {a.conversations_handled}
                    </TableCell>
                    <TableCell
                      data-rotulo={t("1ª resposta (média / mediana)")}
                      className={`${CELULA_DE_NUMERO} max-md:col-span-2`}
                    >
                      {formatarDuracao(a.avg_first_response_seconds)} ·{" "}
                      {formatarDuracao(a.median_first_response_seconds)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </Card>

      {/* Satisfação e perdas lado a lado. A nota é a que o cliente deu ao
          encerrar: atendente vê a dele; gerente vê a empresa e a quebra por
          atendente (a rota decide). As perdas (#1537) são manager+, porque é o
          funil inteiro. Sem elas, a satisfação ocupa a linha. */}
      <div className={canCompare ? "grid items-start gap-4 lg:grid-cols-2" : "grid gap-4"}>
        <CsatPanel
          className="min-w-0"
          nomes={
            new Map(
              (team.data?.data ?? []).map(
                (m) => [m.user_id, m.full_name ?? m.email ?? ""] as [string, string],
              ),
            )
          }
        />
        {canCompare ? <PerdasPanel className="min-w-0" /> : null}
      </div>

      {/* Previsão ponderada do funil (issue #1535): por mês × moeda, com os
          baldes "sem data" e "sem probabilidade" à parte. */}
      <PrevisaoPanel />

      {/* Relatório "Por canal" (issue #2390): o mesmo corte de período e de
          atendente da página, agora pelo NÚMERO — a unidade de trabalho da
          operação (rodízio #1330). Fora do filtro de atendente a RLS é quem
          escopa: agent vê as próprias conversas, manager+ a organização. */}
      <CanaisPanel owner={selectedOwner} />
    </div>
  );
}
