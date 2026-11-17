"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import Link from "next/link";
import { format } from "date-fns";
import { useT } from "@/hooks/i18n/useT";
import { CaretLeft } from "@/lib/ui/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useLgpdRequest } from "@/hooks/useLgpdRequest";
import { prazoEmBr } from "@/lib/lgpd/sla";
import { SlaTimeline } from "./SlaTimeline";
import { PreviewPanel } from "./PreviewPanel";
import { ApproveButton } from "./ApproveButton";
import { AuditTrail } from "./AuditTrail";
import type { LgpdRequestStatus, LgpdRequestType } from "@/hooks/useLgpdRequests";

interface Props {
  id: string;
  /** Volta para a lista. O hub de `/account-suspended` passa o próprio endereço (ver `RequestsTable`). */
  hrefDaLista?: string;
}

const TYPE_LABELS: Record<LgpdRequestType, string> = {
  redact: "Anonimização cliente",
  data_request: "Solicitação de dados",
  store_redact: "Anonimizar empresa",
};

const STATUS_LABELS: Record<LgpdRequestStatus, string> = {
  received: "Recebido",
  processing: "Processando",
  completed: "Concluído",
  failed: "Falhou",
  pending_review: "Revisão pendente",
};

// Só a cor do selo, a mesma da lista: aberto em âmbar, andando em azul,
// resolvido em cinza, falha em vermelho.
const STATUS_VARIANT: Record<LgpdRequestStatus, "neutral" | "warning" | "error" | "info"> = {
  received: "warning",
  processing: "info",
  completed: "neutral",
  failed: "error",
  pending_review: "warning",
};

export function LgpdRequestDetail({ id, hrefDaLista = "/app/lgpd/requests" }: Props) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const { data, isLoading, error, refetch, isFetching } = useLgpdRequest(id);

  if (isLoading) {
    // O esqueleto ocupa a altura do que chega: o cartão do pedido e os detalhes
    // de um lado, o prazo e a trilha do outro.
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-9 w-32 rounded-full" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-4">
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
          <div className="flex flex-col gap-4">
            <Skeleton className="h-64 rounded-xl" />
            <Skeleton className="h-44 rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card role="alert" className="flex flex-col items-start gap-3 p-5 text-sm text-error-fg">
        <p>{t("Falha ao carregar solicitação.")}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" carregando={isFetching} onClick={() => void refetch()}>
            {t("Tentar novamente")}
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <Link href={hrefDaLista}>{t("Solicitações")}</Link>
          </Button>
        </div>
      </Card>
    );
  }

  const { request, audit_trail, signed_pdf_url, signed_json_url, titular } = data.data;

  const shortId = request.id.slice(0, 8);
  const typeLabel = t(TYPE_LABELS[request.request_type] ?? request.request_type);
  const statusLabel = t(STATUS_LABELS[request.status] ?? request.status);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* A porta de volta para a lista. */}
      <div>
        <Button variant="ghost" size="sm" asChild className="-ml-2 gap-1 text-muted-foreground">
          <Link href={hrefDaLista}>
            <CaretLeft size={14} aria-hidden />
            {t("Solicitações")}
          </Link>
        </Button>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        {/* Esquerda: o pedido, o que dá para fazer com ele e os dados dele. */}
        <div className="flex min-w-0 flex-col gap-4">
          <Card className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {/* O título da tela é da casca: aqui é o título do cartão. */}
                <h2 className="ds-titulo-de-cartao mr-1 font-mono">#{shortId}</h2>
                <Badge variant={STATUS_VARIANT[request.status] ?? "neutral"} className="whitespace-nowrap">
                  {statusLabel}
                </Badge>
                <Badge variant="neutral" className="whitespace-nowrap">
                  {typeLabel}
                </Badge>
                {request.emergency && (
                  <Badge variant="error" className="whitespace-nowrap">
                    {t("Urgente")}
                  </Badge>
                )}
              </div>

              <p className="text-sm text-muted-foreground">
                {t("Recebido em")}{" "}
                {format(new Date(request.received_at), `dd/MM/yyyy '${t("às")}' HH:mm`, { locale: localeDaData })}
                {request.due_at && (
                  <>
                    {" · "}
                    {t("Vence em")} {prazoEmBr(request.due_at)}
                  </>
                )}
              </p>
            </div>

            {/* Export download: delivered (completed) or for the operator to deliver by
                hand (pending_review). São DOIS arquivos: o PDF e a cópia que ele resume
                (issue #2341) — o manual entregava só o primeiro. */}
            {(signed_pdf_url || signed_json_url) && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface-elevated px-4 py-3 text-sm">
                <span>{t("Relatório de exportação disponível (expira em 72h).")}</span>
                <div className="flex flex-wrap items-center gap-2">
                  {signed_pdf_url && (
                    <Button size="sm" variant="outline" asChild className="shrink-0">
                      <a href={signed_pdf_url} download>
                        {t("Baixar PDF")}
                      </a>
                    </Button>
                  )}
                  {signed_json_url && (
                    <Button size="sm" variant="outline" asChild className="shrink-0">
                      <a href={signed_json_url} download>
                        {t("Baixar arquivo de dados (data.json)")}
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Action row */}
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <PreviewPanel requestId={request.id} />
              <ApproveButton
                requestId={request.id}
                requestType={request.request_type}
                status={request.status}
                titular={titular}
              />
            </div>
          </Card>

          {/* Request info */}
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="ds-titulo-de-cartao">{t("Detalhes")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Row label={t("ID completo")} value={request.id} mono />
              <Row label={t("Tipo")} value={typeLabel} />
              <Row label={t("Status")} value={statusLabel} />
              <Row label={t("Origem")} value={request.source ?? "—"} />
              <Row label={t("Escopo")} value={request.scope} />
              <Row label={t("Tentativas")} value={String(request.attempts)} />
              {request.contact_id && <Row label="Contact ID" value={request.contact_id} mono />}
              {request.external_customer_id && (
                <Row label="External customer ID" value={request.external_customer_id} />
              )}
              {request.completed_at && (
                <Row
                  label={t("Concluído em")}
                  value={format(new Date(request.completed_at), "dd/MM/yyyy HH:mm", { locale: localeDaData })}
                />
              )}
              {request.error_message && (
                <div className="rounded-lg bg-error-bg px-3 py-2">
                  <p className="text-xs text-muted-foreground">{t("Erro")}</p>
                  <p className="text-xs break-words text-error-fg">{request.error_message}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Direita: o prazo e a linha do tempo do pedido. */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* SLA Timeline */}
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="ds-titulo-de-cartao">{t("Linha do tempo SLA")}</CardTitle>
            </CardHeader>
            <CardContent>
              {request.due_at ? (
                <SlaTimeline
                  received_at={request.received_at}
                  due_at={request.due_at}
                  request_type={request.request_type}
                />
              ) : (
                <p className="text-sm text-muted-foreground">{t("SLA não definido.")}</p>
              )}
            </CardContent>
          </Card>

          {/* Audit trail */}
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="ds-titulo-de-cartao">
                {t("Trilha de auditoria")} ({audit_trail.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <AuditTrail entries={audit_trail} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground shrink-0">{label}</span>
      {/* `title` dá o valor completo em hover — sem isso um uuid truncado
          (id do contato, id externo) virava informação irrecuperável na
          tela, justo num relatório que existe pra ser conferido. */}
      <span
        className={`text-right truncate ${mono ? "font-mono text-xs" : ""}`}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}
