"use client";

import { useT } from "@/hooks/i18n/useT";
import { usePrevisaoFunil } from "@/hooks/metrics/usePrevisaoFunil";
import { formatValorDoNegocio } from "@/lib/money";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Painel "Previsão" de `/app/metrics` (issue #1535) — mês × moeda.
 *
 * Duas regras de honestidade que a apresentação não pode quebrar:
 *
 * 1. **Moeda diferente não soma.** Cada moeda tem a sua coluna de saldo; não
 *    existe total único na tela, porque não existe na regra
 *    (`lib/leads/previsao.ts`).
 * 2. **"Sem data" e "sem probabilidade" aparecem.** São o que falta calibrar,
 *    não zero: somá-los em silêncio faria a promessa sumir com o valor que não
 *    foi contado.
 */
export function PrevisaoPanel() {
  const t = useT();
  const { data, isLoading, isError } = usePrevisaoFunil();

  if (isLoading) {
    // Esqueleto com a altura do cartão com dados (título, frase e a tabela).
    return (
      <Card aria-busy="true" aria-label={t("Previsão")}>
        <div className="flex flex-col gap-3 p-4 sm:p-5">
          <Skeleton className="h-6 w-32 max-w-full" />
          <Skeleton className="h-4 w-72 max-w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      </Card>
    );
  }

  if (isError || !data) {
    return (
      <Card>
        <div className="p-4 sm:p-5">
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Previsão")}</h3>
          <p className="mt-2 text-sm text-destructive">{t("Erro ao carregar a previsão.")}</p>
        </div>
      </Card>
    );
  }

  const vazia =
    data.meses.length === 0 && data.sem_data.length === 0 && data.sem_probabilidade.length === 0;

  return (
    <Card>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <div>
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Previsão")}</h3>
          <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
            {data.fonte === "ia_quando_houver"
              ? t("Chance vinda da inteligência artificial quando existe, e da etapa quando não.")
              : t("Chance de fechamento definida em cada etapa do funil.")}
          </p>
        </div>

        {vazia ? (
          <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
            {t("Nenhum negócio aberto com valor neste funil.")}
          </p>
        ) : null}

        {/* A caixa que rola é a da tabela, não a tela: cinco colunas de valor em
            reais não quebram linha e passam dos 390px do celular. Por isso a
            tabela é crua, com caixa própria, e não a da fundação. */}
        {data.meses.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-[15px] lg:text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[13px] text-muted-foreground">
                  <th className="h-10 pr-3 font-medium">{t("Mês")}</th>
                  <th className="h-10 px-3 font-medium">{t("Moeda")}</th>
                  <th className="h-10 px-3 text-right font-medium">{t("Ponderado")}</th>
                  <th className="h-10 px-3 text-right font-medium">{t("Bruto")}</th>
                  <th className="h-10 pl-3 text-right font-medium">{t("Negócios")}</th>
                </tr>
              </thead>
              <tbody>
                {data.meses.map((faixa) => (
                  <tr
                    key={`${faixa.moeda}-${faixa.mes}`}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums">{faixa.mes}</td>
                    <td className="px-3 py-2.5">{faixa.moeda}</td>
                    <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                      {formatValorDoNegocio(faixa.ponderado_cents, faixa.moeda)}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap text-muted-foreground tabular-nums">
                      {formatValorDoNegocio(faixa.bruto_cents, faixa.moeda)}
                    </td>
                    <td className="py-2.5 pl-3 text-right tabular-nums">{faixa.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data.sem_data.length > 0 && (
          <div className="text-[15px] leading-snug lg:text-sm">
            <p className="text-[13px] font-medium text-muted-foreground">
              {t("Sem data prevista: entram, mas sem mês no cronograma")}
            </p>
            {data.sem_data.map((balde) => (
              <p key={`sem-data-${balde.moeda}`} className="tabular-nums">
                {balde.moeda}: {formatValorDoNegocio(balde.ponderado_cents, balde.moeda)} ·{" "}
                {t("bruto")} {formatValorDoNegocio(balde.bruto_cents, balde.moeda)} · {balde.n}{" "}
                {t("negócios")}
              </p>
            ))}
          </div>
        )}

        {data.sem_probabilidade.length > 0 && (
          <div className="text-[15px] leading-snug lg:text-sm">
            <p className="text-[13px] font-medium text-muted-foreground">
              {t("Sem chance definida na etapa, falta calibrar")}
            </p>
            {data.sem_probabilidade.map((balde) => (
              <p key={`sem-prob-${balde.moeda}`} className="tabular-nums">
                {balde.moeda}: {formatValorDoNegocio(balde.bruto_cents, balde.moeda)} · {balde.n}{" "}
                {t("negócios")}
              </p>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
