"use client";

/**
 * A EVOLUÇÃO DOS GANHOS no Desempenho (issue #3024, fatia 1).
 *
 * A tela mostrava só número e tabela — dava para saber QUANTO, não PARA ONDE
 * ESTÁ INDO. Este painel entrega a TENDÊNCIA: um gráfico de linha com a
 * quantidade de ganhos por balde de tempo (dia, semana ou mês) e, logo abaixo,
 * no MESMO `Card`, a tabela desses mesmos baldes. Nenhum número que já estava
 * na tela é tocado: a série é um recorte novo, não uma segunda versão do que
 * os outros painéis dizem.
 *
 * O balde sem ganho APARECE com zero — a conta (`lib/metrics/serie-temporal`)
 * nasce dos baldes da janela, não dos dias com ganho, justamente para o vale
 * não sumir do gráfico. Aqui só se apresenta.
 */
import { useId, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { useSerieTemporal } from "@/hooks/metrics/useSerieTemporal";
import type { Granularidade } from "@/lib/metrics/serie-temporal";

/**
 * O rótulo do balde na data: `AAAA-MM` vira mês/ano, `AAAA-MM-DD` vira dia/mês.
 * O idioma é o da sessão — o `Intl` do browser segue o `tagDeIdioma` do produto,
 * nunca um "pt-BR" escrito à mão.
 */
function rotuloDoBalde(balde: string, tagDoIdioma: string): string {
  const dia = balde.length === 7 ? `${balde}-01` : balde;
  const d = new Date(`${dia}T00:00:00`);
  if (Number.isNaN(d.getTime())) return balde;
  return balde.length === 7
    ? d.toLocaleDateString(tagDoIdioma, { month: "2-digit", year: "numeric" })
    : d.toLocaleDateString(tagDoIdioma, { day: "2-digit", month: "2-digit" });
}

export function SeriePanel({ className }: { className?: string }) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const [granularidade, setGranularidade] = useState<Granularidade>("dia");
  const [tabelaAberta, setTabelaAberta] = useState(false);
  const idDaTabela = useId();
  const { data, isLoading, isError } = useSerieTemporal(granularidade);

  // O controle de granularidade fica no cartão em todos os estados: trocar de
  // "Dia" para "Mês" não pode fazer o cabeçalho sumir e voltar.
  //
  // "Ver tabela" mora no cabeçalho, ao lado do total: numa linha só dele, embaixo
  // do gráfico, ele somava 44px a um cartão que já era o dobro da meta ao lado.
  const cabecalho = (total: number | null, comTabela = false) => (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h3 className="ds-titulo-de-cartao text-foreground">{t("Ganhos por período")}</h3>
        {total === null ? null : (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] leading-snug text-muted-foreground tabular-nums">
            <span>
              {t("Ganhos")} · {total}
            </span>
            {comTabela ? (
              <button
                type="button"
                aria-expanded={tabelaAberta}
                aria-controls={idDaTabela}
                onClick={() => setTabelaAberta((v) => !v)}
                className="min-h-11 cursor-pointer font-medium text-accent hover:underline lg:min-h-0"
              >
                {tabelaAberta ? t("Esconder tabela") : t("Ver tabela")}
              </button>
            ) : null}
          </p>
        )}
      </div>
      <ControleSegmentado<Granularidade>
        rotulo={t("Granularidade")}
        valor={granularidade}
        onMudar={setGranularidade}
        carregando={isLoading}
        opcoes={[
          { id: "dia", rotulo: t("Dia") },
          { id: "semana", rotulo: t("Semana") },
          { id: "mes", rotulo: t("Mês") },
        ]}
      />
    </div>
  );

  if (isLoading) {
    // O esqueleto tem a altura do gráfico (h-64; h-48 no computador).
    return (
      <Card className={className} aria-busy="true" aria-label={t("Ganhos por período")}>
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          {cabecalho(null)}
          <Skeleton className="h-64 w-full lg:h-48" />
        </div>
      </Card>
    );
  }

  if (isError || !data) {
    return (
      <Card className={className}>
        <div className="flex flex-col gap-3 p-4 sm:p-5">
          {cabecalho(null)}
          <p className="text-sm text-destructive">{t("Erro ao carregar a evolução dos ganhos.")}</p>
        </div>
      </Card>
    );
  }

  const serie = data.data;
  const baldes = serie.baldes;
  const formatar = (n: number) => n.toLocaleString(tagDoIdioma);
  const semGanhos = baldes.length === 0 || baldes.every((b) => b.ganhos === 0);
  // Um rótulo a cada N baldes, sempre o mesmo passo: com "preserveStartEnd" o
  // recharts alternava de 3 em 3 e de 2 em 2 dias, e os últimos se amontoavam.
  const passoDoEixo = Math.max(0, Math.ceil(baldes.length / 8) - 1);

  return (
    <Card className={className}>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        {cabecalho(serie.total, !semGanhos)}
        {/* Nautilus (Etapa 10): sem nenhum ganho, um aviso no lugar da linha reta
            no zero; e a tabela, que no "Dia" tem 31 linhas, fica recolhida. */}
        {semGanhos ? (
          <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
            {t("Sem ganhos no período.")}
          </p>
        ) : (
          <>
            {/* 192px no computador: com 256px o cartão media o dobro da meta ao
                lado e deixava um buraco de 213px embaixo dela. */}
            <div data-testid="ganhos-no-tempo" className="h-64 w-full lg:h-48">
              <ResponsiveContainer width="100%" height="100%">
                {/* Como no desenho: linha reta entre os pontos com área azul clara
                    embaixo e grade só na horizontal. A curva suavizada inventava
                    subidas e descidas entre dois dias que não existiram. */}
                <AreaChart data={baldes} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} className="stroke-border" />
                  <XAxis
                    dataKey="balde"
                    tickFormatter={(v: string) => rotuloDoBalde(v, tagDoIdioma)}
                    tick={{ fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                    interval={passoDoEixo}
                  />
                  <YAxis
                    tick={{ fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                    tickFormatter={formatar}
                    width={45}
                  />
                  <Tooltip
                    formatter={(value) => [formatar(Number(value)), t("Ganhos")]}
                    labelFormatter={(label) => rotuloDoBalde(String(label), tagDoIdioma)}
                    contentStyle={{
                      borderRadius: "8px",
                      fontSize: "12px",
                      // Tokens de verdade do globals.css: `--border` resolve
                      // para hex e `hsl()` não aceita hex — a borda sumia.
                      border: "1px solid var(--color-border)",
                      background: "var(--color-surface)",
                    }}
                  />
                  <Area
                    type="linear"
                    dataKey="ganhos"
                    fill="var(--color-accent-soft)"
                    fillOpacity={1}
                    // `--accent` não existe no globals.css: o `hsl()` em volta dele
                    // computava `none` e a linha não aparecia. `--color-accent`
                    // segue a marca do revendedor.
                    stroke="var(--color-accent)"
                    strokeWidth={2}
                    dot={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {(() => {
              const tabela = (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Período")}</TableHead>
                      <TableHead numerico>{t("Ganhos")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {baldes.map((b) => (
                      <TableRow key={b.balde}>
                        <TableCell className="font-medium tabular-nums">
                          {rotuloDoBalde(b.balde, tagDoIdioma)}
                        </TableCell>
                        <TableCell numerico>{formatar(b.ganhos)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              );
              // A tabela fica no DOM recolhida (`hidden`), como ficava dentro do
              // `<details>`: o botão do cabeçalho só a mostra.
              return (
                <div id={idDaTabela} hidden={!tabelaAberta}>
                  {tabela}
                </div>
              );
            })()}
            {serie.truncado && (
              <p className="text-[13px] leading-snug text-muted-foreground">
                {t("Série cortada no teto de leitura.")}
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
