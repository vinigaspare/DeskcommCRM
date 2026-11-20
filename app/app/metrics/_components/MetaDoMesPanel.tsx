"use client";

/**
 * Meta do mês e progresso no Desempenho (issue #3025, fatia 1).
 *
 * ─── Por que este painel existe ─────────────────────────────────────────────
 * A tela mostrava só o realizado. Sem ALVO não há percentual, e a comparação
 * mês a mês ficava na cabeça de quem cobra o time. Aqui estão os quatro números,
 * com a MESMA régua de barra do card de funil logo abaixo: o que muda de um
 * painel para o outro é o denominador, não o desenho.
 *
 * ─── Por que o estado chega por prop ────────────────────────────────────────
 * Quem busca é o `MetricsClient` (um pedido só para a tela). O painel recebe
 * carregando/erro/vazio/ok e por isso é medido em DOM sem banco e sem mock de
 * rede — o que precisa de prova aqui é o DESFECHO de cada estado, e o mais
 * importante deles é o VAZIO: "sem meta" é ausência de cadastro, e mostrar
 * `0 de 0` ali seria afirmar que a empresa não vendeu nada.
 *
 * ─── O desenho (base E) ─────────────────────────────────────────────────────
 * A primeira meta (a da empresa, quando existe) vai no anel, com "feito de
 * alvo" no meio. As demais (uma por funil) vão em barra, embaixo. Projeção e
 * dias que faltam NÃO entram: nenhuma rota devolve, e a tela não calcula.
 *
 * ─── O caso atingido ───────────────────────────────────────────────────────
 * Percentual acima de 100 é informação (vendeu mais do que a meta), mas a barra
 * para em 100% e "quanto falta" fica ausente em vez de negativo: `-7` seria uma
 * dívida que não existe.
 */
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AnelDeProgresso, BarraDeProgresso } from "@/components/ui/progresso";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/hooks/i18n/useT";
import { mesLegivel } from "@/lib/metas/periodo";

export interface MetaDaEmpresa {
  id: string;
  escopo: "empresa" | "funil";
  pipeline_id: string | null;
  pipeline_nome: string | null;
  alvo: number;
  realizado: number;
  percentual: number;
  falta: number;
  atingida: boolean;
}

export type EstadoDaMeta = "carregando" | "erro" | "vazio" | "ok";

interface Props {
  estado: EstadoDaMeta;
  /** O 1º dia do mês da meta, como `YYYY-MM-01`; nulo quando não há meta. */
  periodo: string | null;
  metas: readonly MetaDaEmpresa[];
  /** manager+: mostra a porta do cadastro em Configurações. */
  podeConfigurar: boolean;
  className?: string;
}

/** A barra e o anel param em 100: acima disso é informação do percentual, não do desenho. */
function preenchido(percentual: number): number {
  return Math.min(100, Math.max(0, percentual));
}

export function MetaDoMesPanel({ estado, periodo, metas, podeConfigurar, className }: Props) {
  const t = useT();
  const mes = mesLegivel(periodo);
  const [principal, ...demais] = metas;

  return (
    <Card className={className}>
      <div className="flex h-full flex-col gap-4 p-4 sm:p-5">
        <div>
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Meta do mês")}</h3>
          <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
            {t("Vendas ganhas")}
            {mes ? ` · ${mes}` : ""}
          </p>
        </div>

        {/* O esqueleto tem a altura do anel (120px): a tela não pula quando a meta chega. */}
        {estado === "carregando" ? (
          <div
            className="flex items-center gap-4"
            aria-busy="true"
            aria-label={t("Carregando a meta do mês")}
          >
            <Skeleton className="size-[120px] shrink-0 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-32 max-w-full" />
              <Skeleton className="h-7 w-40 max-w-full rounded-full" />
            </div>
          </div>
        ) : null}

        {estado === "erro" ? (
          <p className="text-sm text-muted-foreground">
            {t(
              "Não consegui carregar a meta do mês — isto é uma falha de leitura, não a ausência de meta.",
            )}
          </p>
        ) : null}

        {estado === "vazio" ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-[15px] font-medium text-foreground lg:text-sm">
              {t("Nenhuma meta cadastrada para este mês.")}
            </p>
            <p className="text-sm text-muted-foreground">
              {t(
                "Defina a meta em Configurações › Metas para ver aqui o quanto já foi feito e o quanto falta.",
              )}
            </p>
            {podeConfigurar ? (
              <Button asChild variant="outline" className="mt-1">
                <Link href="/app/settings/metas">{t("Definir a meta")}</Link>
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("Só quem administra a empresa define a meta.")}
              </p>
            )}
          </div>
        ) : null}

        {estado === "ok" && principal ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3" data-meta-id={principal.id}>
            <AnelDeProgresso
              valor={preenchido(principal.percentual)}
              rotulo={t("Meta do mês")}
              tamanho={120}
              espessura={11}
              tom={principal.atingida ? "sucesso" : "destaque"}
            >
              {/* Número em peso leve, como os números grandes da base E. */}
              <span className="text-xl font-light whitespace-nowrap text-foreground tabular-nums">
                <span data-meta="realizado">{principal.realizado}</span> {t("de")}{" "}
                <span data-meta="alvo">{principal.alvo}</span>
              </span>
            </AnelDeProgresso>
            <div className="flex min-w-36 flex-1 flex-col items-start gap-2">
              <p className="max-w-full truncate text-[15px] font-medium text-foreground lg:text-sm">
                {principal.escopo === "funil"
                  ? (principal.pipeline_nome ?? t("Funil"))
                  : t("Empresa")}
              </p>
              <p className="text-sm text-muted-foreground tabular-nums">
                <span data-meta="percentual">{principal.percentual}%</span> {t("da meta")}
              </p>
              <SeloDoQueFalta meta={principal} />
            </div>
          </div>
        ) : null}

        {estado === "ok" && demais.length > 0 ? (
          <ul className="flex flex-col gap-4 border-t border-border pt-4">
            {demais.map((m) => {
              const nome = m.escopo === "funil" ? (m.pipeline_nome ?? t("Funil")) : t("Empresa");
              return (
                <li key={m.id} className="flex flex-col gap-2" data-meta-id={m.id}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-[15px] font-medium text-foreground lg:text-sm">
                      {nome}
                    </span>
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                      <span data-meta="realizado">{m.realizado}</span> {t("de")}{" "}
                      <span data-meta="alvo">{m.alvo}</span> ·{" "}
                      <span data-meta="percentual">{m.percentual}%</span> {t("da meta")}
                    </span>
                  </div>
                  <BarraDeProgresso
                    valor={preenchido(m.percentual)}
                    rotulo={nome}
                    tom={m.atingida ? "sucesso" : "destaque"}
                  />
                  <SeloDoQueFalta meta={m} />
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}

/** "Faltam 7 para a meta", ou "Meta atingida." Nunca falta negativa. */
function SeloDoQueFalta({ meta }: { meta: MetaDaEmpresa }) {
  const t = useT();
  return meta.atingida ? (
    <Badge variant="success" className="whitespace-nowrap">
      {t("Meta atingida.")}
    </Badge>
  ) : (
    <Badge className="whitespace-nowrap">
      {/* Um texto só dentro do selo: em filhos soltos o espaço entre eles virava
          o vão largo do selo, "Faltam  3  para a meta". */}
      <span>
        {t("Faltam")}{" "}
        <span className="tabular-nums" data-meta="falta">
          {meta.falta}
        </span>{" "}
        {t("para a meta")}
      </span>
    </Badge>
  );
}
