"use client";

/**
 * Quadro "POR CANAL" (issue #2390) — linha = canal/conexão, colunas = volume de
 * conversas, 1ª resposta (média) e vazamento ("Sem resposta").
 *
 * É o corte que faltava em `/app/metrics`: as telas existentes cortam por
 * atendente e por atividade, e a operação se organiza por NÚMERO (rodízio
 * #1330, paixa por conexão #2318). A conta mora na RPC `fn_channel_metrics`
 * (migration 0590) com a régua da irmã; esta tela só apresenta — somar de novo
 * aqui faria a tela e o teste dizerem coisas diferentes.
 *
 * Mesma forma da tabela "Performance por atendente" ao lado: mesmo `Card`,
 * mesma `Table`, o mesmo filtro de atendente da página e a mesma frase de
 * período vazio. Canal arquivado APARECE, marcado — a conversa existiu.
 */
import { Card } from "@/components/ui/card";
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
import { useChannelMetrics } from "@/hooks/metrics/useChannelMetrics";
import { formatarDuracao, rotuloCanal, totalDeConversas } from "@/lib/metrics/canais";

/** A mesma célula do ranking de `MetricsClient`: "Rótulo valor" no cartão do celular. */
const CELULA_DE_NUMERO =
  "text-right tabular-nums max-md:p-0 max-md:text-left max-md:before:mr-1 max-md:before:text-muted-foreground max-md:before:content-[attr(data-rotulo)]";

interface Props {
  /** O filtro de atendente da página (`null` = todos); a RLS escopa quem olha. */
  owner: string | null;
}

export function CanaisPanel({ owner }: Props) {
  const t = useT();
  const { data, isLoading, isError } = useChannelMetrics(owner);

  if (isLoading) {
    // Esqueleto com a altura do cartão (título e três linhas).
    return (
      <Card aria-busy="true" aria-label={t("Por canal")}>
        <div className="flex flex-col gap-3 p-4 sm:p-5">
          <Skeleton className="h-6 w-40 max-w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      </Card>
    );
  }

  if (isError || !data) {
    return (
      <Card>
        <div className="p-4 sm:p-5">
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Por canal")}</h3>
          <p className="mt-2 text-sm text-destructive">{t("Erro ao carregar os canais.")}</p>
        </div>
      </Card>
    );
  }

  const canais = data.data.channels;
  const total = totalDeConversas(canais);

  return (
    <Card>
      <div className="flex flex-col gap-3 p-4 sm:p-5">
        <div>
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Por canal")}</h3>
          <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
            <span className="tabular-nums">{total}</span>{" "}
            {total === 1 ? t("conversa") : t("conversas")}
            {owner ? ` ${t("do atendente")}` : ""}
          </p>
        </div>
        {canais.length === 0 ? (
          <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
            {t("Sem atividade no período.")}
          </p>
        ) : (
          <Table className="max-md:block">
            <TableHeader className="max-md:hidden">
              <TableRow>
                <TableHead>{t("Canal")}</TableHead>
                <TableHead numerico>{t("Conversas")}</TableHead>
                <TableHead numerico>{t("1ª resposta (média)")}</TableHead>
                <TableHead numerico>{t("Sem resposta")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-md:block">
              {canais.map((c) => (
                <TableRow
                  key={c.channel_session_id}
                  className="max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:py-2"
                >
                  <TableCell className="font-medium max-md:col-span-2 max-md:p-0">
                    {rotuloCanal(c, t)}
                    {c.is_archived ? (
                      <span className="text-muted-foreground"> ({t("arquivado")})</span>
                    ) : null}
                  </TableCell>
                  <TableCell data-rotulo={t("Conversas")} className={CELULA_DE_NUMERO}>
                    {c.conversations_handled}
                  </TableCell>
                  <TableCell data-rotulo={t("1ª resposta (média)")} className={CELULA_DE_NUMERO}>
                    {formatarDuracao(c.avg_first_response_seconds)}
                  </TableCell>
                  <TableCell data-rotulo={t("Sem resposta")} className={CELULA_DE_NUMERO}>
                    {c.sem_resposta}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </Card>
  );
}
