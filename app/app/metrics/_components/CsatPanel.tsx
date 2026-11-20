"use client";

/**
 * Nautilus: o quadro "Pesquisa de satisfação" — a nota que o cliente deu ao
 * encerrar, nos últimos 30 dias. A conta mora em `/api/v1/metrics/csat`
 * (`resumoDasNotas`); esta tela só apresenta.
 */
import { Card } from "@/components/ui/card";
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
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { useCsatMetrics } from "@/hooks/metrics/useCsatMetrics";

interface Props {
  /** id → nome, do filtro de atendentes da página (manager+). */
  nomes: Map<string, string>;
  className?: string;
}

export function CsatPanel({ nomes, className }: Props) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const { data, isLoading, isError } = useCsatMetrics();

  // Uma casa depois da vírgula, na pontuação do idioma de quem olha ("4,8").
  const nota = (media: number | null) =>
    media === null
      ? "–"
      : media.toLocaleString(tagDoIdioma, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  if (isLoading) {
    // A altura do cartão com dados (número, quatro medidas e cinco barras).
    return (
      <Card className={className} aria-busy="true" aria-label={t("Pesquisa de satisfação")}>
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          <Skeleton className="h-6 w-48 max-w-full" />
          <Skeleton className="h-12 w-40 max-w-full" />
          <Skeleton className="h-12 w-full" />
          <div className="flex flex-col gap-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        </div>
      </Card>
    );
  }
  if (isError || !data) {
    return (
      <Card className={className}>
        <div className="p-4 sm:p-5">
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Pesquisa de satisfação")}</h3>
          <p className="mt-2 text-sm text-destructive">
            {t("Erro ao carregar a pesquisa de satisfação.")}
          </p>
        </div>
      </Card>
    );
  }

  const m = data.data;
  const maior = Math.max(1, ...m.distribuicao);
  return (
    <Card className={className}>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <h3 className="ds-titulo-de-cartao text-foreground">{t("Pesquisa de satisfação")}</h3>
        {m.enviadas === 0 ? (
          <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
            {t("Nenhuma pesquisa enviada no período. Ligue em Ajustes › Distribuição de atendimento.")}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
              <p className="ds-numero-grande whitespace-nowrap text-foreground">
                <span className="sr-only">{t("Nota média")} </span>
                {nota(m.media)}
              </p>
              <p className="border-l border-border pl-4 text-[15px] leading-snug text-muted-foreground lg:text-sm">
                <span className="tabular-nums">{m.respostas}</span>{" "}
                {m.respostas === 1 ? t("resposta") : t("respostas")}
              </p>
            </div>
            <dl className="grid grid-cols-3 gap-3 border-y border-border py-3">
              <Numero
                rotulo={t("Satisfeitos (4 e 5)")}
                valor={m.satisfeitos_pct === null ? "–" : `${m.satisfeitos_pct}%`}
              />
              <Numero rotulo={t("Enviadas")} valor={String(m.enviadas)} />
              <Numero
                rotulo={t("Responderam")}
                valor={m.taxa_de_resposta_pct === null ? "–" : `${m.taxa_de_resposta_pct}%`}
              />
            </dl>
            <ul className="flex flex-col gap-3">
              {[5, 4, 3, 2, 1].map((n) => {
                const qtd = m.distribuicao[n - 1] ?? 0;
                return (
                  <li key={n} className="flex items-center gap-3 text-[15px] lg:text-sm">
                    <span className="w-14 shrink-0 whitespace-nowrap text-foreground tabular-nums">
                      {t("Nota")} {n}
                    </span>
                    <BarraDeProgresso
                      valor={qtd}
                      maximo={maior}
                      rotulo={`${t("Nota")} ${n}`}
                      className="h-2 min-w-0 flex-1"
                    />
                    <span className="w-8 shrink-0 text-right font-semibold text-foreground tabular-nums">
                      {qtd}
                    </span>
                  </li>
                );
              })}
            </ul>
            {m.por_atendente.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Atendente")}</TableHead>
                    <TableHead numerico>{t("Respostas")}</TableHead>
                    <TableHead numerico>{t("Nota média")}</TableHead>
                    <TableHead numerico>{t("Satisfeitos")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {m.por_atendente.map((a) => (
                    <TableRow key={a.user_id ?? "sem-dono"}>
                      <TableCell>
                        {a.user_id
                          ? (nomes.get(a.user_id) ?? t("Atendente"))
                          : t("Sem responsável")}
                      </TableCell>
                      <TableCell numerico>{a.respostas}</TableCell>
                      <TableCell numerico>{nota(a.media)}</TableCell>
                      <TableCell numerico>
                        {a.satisfeitos_pct === null ? "–" : `${a.satisfeitos_pct}%`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] leading-snug text-muted-foreground">{rotulo}</dt>
      <dd className="mt-0.5 text-[15px] font-semibold text-foreground tabular-nums lg:text-sm">
        {valor}
      </dd>
    </div>
  );
}
