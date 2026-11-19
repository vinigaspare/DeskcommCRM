"use client";

/**
 * Relatório "PERDAS" (issue #1537) — por motivo, por categoria e pela etapa de
 * onde o negócio saiu, em quantidade e em valor POR MOEDA.
 *
 * As tabelas são as chaves de `agruparPerdas`, na ordem que ela devolve (maior
 * primeiro): a conta mora em `lib/metrics/perdas.ts`, testada, e esta tela só
 * apresenta — reimplementar a soma aqui faria a tela e o teste dizerem coisas
 * diferentes.
 *
 * Base E: um corte por vez (motivo, categoria ou etapa), escolhido no controle
 * segmentado do cartão, em barras. O valor só existe POR MOEDA (a rota não
 * devolve valor por motivo), então ele fica no rodapé, moeda por moeda.
 *
 * Só manager+ (a rota é manager+): é o funil inteiro, não o pedaço de quem
 * olha.
 */
import { useState } from "react";

import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { BarraDeProgresso } from "@/components/ui/progresso";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useT } from "@/hooks/i18n/useT";
import { usePerdasMetrics } from "@/hooks/metrics/usePerdasMetrics";
import { SEM_CATEGORIA, SEM_ETAPA, SEM_MOEDA, SEM_MOTIVO } from "@/lib/metrics/perdas";
import { formatValorDoNegocio } from "@/lib/money";
import { rotuloDoMotivoDePerda } from "@/lib/schemas/leads";

function formataMoeda(moeda: string, cents: number): string {
  if (!/^[A-Z]{3}$/.test(moeda)) return "—";
  return formatValorDoNegocio(cents, moeda);
}

/** Os rótulos que o SERVIDOR põe no lugar da ausência: texto do produto, traduzível. */
const SENTINELAS = new Set<string>([SEM_MOTIVO, SEM_CATEGORIA, SEM_ETAPA, SEM_MOEDA]);

type Corte = "motivo" | "categoria" | "etapa";

function Bloco({
  titulo,
  linhas,
  coluna,
  rotulo = (chave) => chave,
}: {
  titulo: string;
  linhas: Array<{ chave: string; quantidade: number }>;
  coluna: string;
  /** O que exibir no lugar da chave; nome de etapa e motivo próprio são dado. */
  rotulo?: (chave: string) => string;
}) {
  const t = useT();
  // A lista vem ordenada da maior para a menor; a barra mede contra a primeira.
  const maior = Math.max(1, ...linhas.map((l) => l.quantidade));
  return (
    <div className="flex flex-col gap-3" role="group" aria-label={t(titulo)}>
      <span className="sr-only">{t(coluna)}</span>
      {linhas.length === 0 ? (
        <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
          {t("Nenhuma perda na janela.")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {linhas.map((linha) => {
            const nome = SENTINELAS.has(linha.chave) ? t(linha.chave) : rotulo(linha.chave);
            return (
              <li
                key={linha.chave}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto]"
              >
                <span className="min-w-0 text-[15px] leading-snug font-medium text-foreground max-sm:wrap-anywhere sm:truncate lg:text-sm">
                  {nome}
                </span>
                <span className="text-right text-[15px] font-semibold text-foreground tabular-nums sm:order-last sm:w-8 lg:text-sm">
                  {linha.quantidade}
                </span>
                <BarraDeProgresso
                  valor={linha.quantidade}
                  maximo={maior}
                  rotulo={nome}
                  tom="alerta"
                  className="h-2 max-sm:col-span-2"
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function PerdasPanel({ className }: { className?: string }) {
  const t = useT();
  const [corte, setCorte] = useState<Corte>("motivo");
  const { data, isLoading, isError } = usePerdasMetrics();
  if (isLoading)
    // Esqueleto com a altura do cartão (título, controle, linhas e rodapé).
    return (
      <Skeleton
        className={`h-[420px] w-full rounded-xl ${className ?? ""}`}
        role="status"
        aria-busy="true"
        aria-label={t("Carregando…")}
      />
    );
  if (isError || !data)
    return (
      <Card className={className}>
        <div className="p-4 sm:p-5">
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Perdas")}</h3>
          <p className="mt-2 text-sm text-destructive">
            {t("Erro ao carregar o relatório de perdas.")}
          </p>
        </div>
      </Card>
    );

  const relatorio = data.data;

  return (
    <Card className={className}>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <h3 className="ds-titulo-de-cartao text-foreground">{t("Perdas")}</h3>
            <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
              {t("Por motivo, categoria e etapa de saída: quantidade e valor por moeda.")}
              {relatorio.truncado ? ` ${t("Cortado no limite de leitura.")}` : ""}
            </p>
          </div>
          <ControleSegmentado<Corte>
            rotulo={t("Ver perdas por")}
            valor={corte}
            onMudar={setCorte}
            opcoes={[
              { id: "motivo", rotulo: t("Motivo") },
              { id: "categoria", rotulo: t("Categoria") },
              { id: "etapa", rotulo: t("Etapa") },
            ]}
          />
        </div>

        {corte === "motivo" ? (
          <Bloco
            titulo="Por motivo"
            linhas={relatorio.porMotivo}
            coluna="Motivo"
            rotulo={(motivo) => {
              const canonico = rotuloDoMotivoDePerda(motivo);
              return canonico === motivo ? motivo : t(canonico);
            }}
          />
        ) : corte === "categoria" ? (
          <Bloco titulo="Por categoria" linhas={relatorio.porCategoria} coluna="Categoria" />
        ) : (
          <Bloco titulo="Por etapa de saída" linhas={relatorio.porEtapa} coluna="Etapa" />
        )}

        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <h4 className="text-[13px] font-semibold text-muted-foreground">
            {t("Valor por moeda")}
          </h4>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Moeda")}</TableHead>
                <TableHead numerico>{t("Negócios")}</TableHead>
                <TableHead numerico>{t("Valor")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {relatorio.porMoeda.map((m) => (
                <TableRow key={m.moeda}>
                  <TableCell>{m.moeda === SEM_MOEDA ? t(SEM_MOEDA) : m.moeda}</TableCell>
                  <TableCell numerico>{m.quantidade}</TableCell>
                  <TableCell numerico>{formataMoeda(m.moeda, m.valor_cents)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-[13px] leading-snug text-muted-foreground">
            {t("Moedas nunca são somadas entre si: cada balde é o total da própria moeda.")}
          </p>
        </div>
      </div>
    </Card>
  );
}
