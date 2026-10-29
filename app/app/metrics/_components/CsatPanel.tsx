"use client";

/**
 * Nautilus: o quadro "Pesquisa de satisfação" — a nota que o cliente deu ao
 * encerrar, nos últimos 30 dias. A conta mora em `/api/v1/metrics/csat`
 * (`resumoDasNotas`); esta tela só apresenta.
 */
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useCsatMetrics } from "@/hooks/metrics/useCsatMetrics";

interface Props {
  /** id → nome, do filtro de atendentes da página (manager+). */
  nomes: Map<string, string>;
}

export function CsatPanel({ nomes }: Props) {
  const t = useT();
  const { data, isLoading, isError } = useCsatMetrics();

  if (isLoading) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label={t("Pesquisa de satisfação")}>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Pesquisa de satisfação")}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-destructive">{t("Erro ao carregar a pesquisa de satisfação.")}</p>
        </CardContent>
      </Card>
    );
  }

  const m = data.data;
  const maior = Math.max(1, ...m.distribuicao);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {t("Pesquisa de satisfação")} · {m.respostas} {m.respostas === 1 ? t("resposta") : t("respostas")}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {m.enviadas === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("Nenhuma pesquisa enviada no período. Ligue em Configurações › Atendimento.")}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Numero rotulo={t("Nota média")} valor={m.media === null ? "–" : m.media.toFixed(1)} />
              <Numero rotulo={t("Satisfeitos (4 e 5)")} valor={m.satisfeitos_pct === null ? "–" : `${m.satisfeitos_pct}%`} />
              <Numero rotulo={t("Enviadas")} valor={String(m.enviadas)} />
              <Numero
                rotulo={t("Responderam")}
                valor={m.taxa_de_resposta_pct === null ? "–" : `${m.taxa_de_resposta_pct}%`}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              {[5, 4, 3, 2, 1].map((nota) => {
                const qtd = m.distribuicao[nota - 1] ?? 0;
                return (
                  <div key={nota} className="flex items-center gap-3 text-sm">
                    <span className="w-14 shrink-0 tabular-nums">
                      {t("Nota")} {nota}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(qtd / maior) * 100}%` }} />
                    </div>
                    <span className="w-8 shrink-0 text-right tabular-nums">{qtd}</span>
                  </div>
                );
              })}
            </div>
            {m.por_atendente.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Atendente")}</TableHead>
                    <TableHead className="text-right">{t("Respostas")}</TableHead>
                    <TableHead className="text-right">{t("Nota média")}</TableHead>
                    <TableHead className="text-right">{t("Satisfeitos")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {m.por_atendente.map((a) => (
                    <TableRow key={a.user_id ?? "sem-dono"}>
                      <TableCell>{a.user_id ? (nomes.get(a.user_id) ?? t("Atendente")) : t("Sem responsável")}</TableCell>
                      <TableCell className="text-right tabular-nums">{a.respostas}</TableCell>
                      <TableCell className="text-right tabular-nums">{a.media === null ? "–" : a.media.toFixed(1)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {a.satisfeitos_pct === null ? "–" : `${a.satisfeitos_pct}%`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <p className="text-xl font-semibold tabular-nums">{valor}</p>
    </div>
  );
}
