"use client";
import { useState } from "react";
import Link from "next/link";

import { useT } from "@/hooks/i18n/useT";
import { distanciaDoPrazo } from "@/lib/lgpd/contagem-do-prazo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/empty/EmptyState";
import { ShieldCheck, Warning } from "@/lib/ui/icons";
import {
  useLgpdRequests,
  type LgpdRequestStatus,
  type LgpdRequestType,
  type SlaBucket,
} from "@/hooks/useLgpdRequests";
import { SlaBanner } from "./SlaBanner";

// ── Label helpers ─────────────────────────────────────────────────────────────

const TYPE_LABELS: Record<LgpdRequestType, string> = {
  redact: "Anonimização cliente",
  data_request: "Solicitação dados",
  store_redact: "Anonimizar empresa",
};

const STATUS_LABELS: Record<LgpdRequestStatus, string> = {
  received: "Recebido",
  processing: "Processando",
  completed: "Concluído",
  failed: "Falhou",
  pending_review: "Revisão pendente",
};

// Só a cor do selo (base E): aberto em âmbar, andando em azul, resolvido em
// cinza, falha em vermelho. O texto de cada situação não muda.
type TomDoSelo = "neutral" | "success" | "warning" | "error" | "info";

const STATUS_VARIANT: Record<LgpdRequestStatus, TomDoSelo> = {
  received: "warning",
  processing: "info",
  completed: "neutral",
  failed: "error",
  pending_review: "warning",
};

const SLA_VARIANT: Record<SlaBucket, TomDoSelo> = {
  overdue: "error",
  critical: "error",
  warning: "warning",
  ok: "success",
};

const SLA_LABELS: Record<SlaBucket, string> = {
  overdue: "Vencido",
  critical: "Crítico",
  warning: "Alerta",
  ok: "OK",
};

// ── Date helpers ──────────────────────────────────────────────────────────────

function fmtRelative(iso: string, t: (texto: string) => string): string {
  try {
    const now = Date.now();
    const then = new Date(iso).getTime();
    const diffMs = now - then;
    const diffMin = Math.floor(diffMs / 60_000);
    if (diffMin < 1) return t("agora");
    if (diffMin < 60) return `${diffMin}${t("min atrás")}`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `${diffH}${t("h atrás")}`;
    const diffD = Math.floor(diffH / 24);
    return `${diffD}${t("d atrás")}`;
  } catch {
    return iso;
  }
}

// O rótulo da coluna "Vence em" e o sinal de urgência que pinta a linha vêm de
// `distanciaDoPrazo`, em `lib/lgpd/contagem-do-prazo.ts`.
//
// Aqui ficava `fmtDistance`, e ela media a distância até o INÍCIO do dia do
// prazo: medido, 23 horas dizendo "atrasado hoje" com o prazo ainda por vencer.
// A conta mora em `lib/` para que o teste meça a conta que a TELA faz — um teste
// que reescreve a fórmula no próprio arquivo de teste mede a si mesmo, e foi
// assim que uma regressão de um dia passou verde no #2170.

// ── Select options ────────────────────────────────────────────────────────────

const ALL = "__ALL__";

// ── Component ─────────────────────────────────────────────────────────────────

export function RequestsTable({
  baseDoPedido = "/app/lgpd/requests/",
}: {
  /**
   * Prefixo do "Ver". O hub de `/account-suspended` passa o próprio endereço:
   * o detalhe em `/app/lgpd/requests/[id]` mora sob o layout de `/app`, que
   * devolve a empresa suspensa ao hub. String e não função, porque o hub é
   * Server Component e função não atravessa para o cliente.
   */
  baseDoPedido?: string;
} = {}) {
  const t = useT();
  const [status, setStatus] = useState<LgpdRequestStatus | undefined>();
  const [type, setType] = useState<LgpdRequestType | undefined>();
  const [slaBucket, setSlaBucket] = useState<SlaBucket | undefined>();
  const [page, setPage] = useState(1);

  const q = useLgpdRequests({ status, type, sla_bucket: slaBucket, page, limit: 25 });
  const rows = q.data?.data ?? [];
  const meta = q.data?.meta;
  const comFiltro = Boolean(status || type || slaBucket);
  const limparFiltros = () => {
    setStatus(undefined);
    setType(undefined);
    setSlaBucket(undefined);
    setPage(1);
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* SLA Banner — shown based on full current page data */}
      {!q.isLoading && rows.length > 0 && <SlaBanner requests={rows} />}

      {/* Filtros em pílula (revisão visual de 18/11/2026). No celular a fileira
          rola de lado em vez de empilhar três seletores de largura total. */}
      <div className="-mx-1 flex [scrollbar-width:none] items-center gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">
        <Select
          value={status ?? ALL}
          onValueChange={(v) => {
            setStatus(v === ALL ? undefined : (v as LgpdRequestStatus));
            setPage(1);
          }}
        >
          <SelectTrigger
            aria-label={t("Situação")}
            className="h-11 w-auto shrink-0 gap-2 rounded-full border-transparent bg-surface px-4 shadow-xs lg:h-9"
          >
            <SelectValue placeholder={t("Situação: todas")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t("Situação: todas")}</SelectItem>
            <SelectItem value="received">{t(STATUS_LABELS.received)}</SelectItem>
            <SelectItem value="processing">{t(STATUS_LABELS.processing)}</SelectItem>
            <SelectItem value="completed">{t(STATUS_LABELS.completed)}</SelectItem>
            <SelectItem value="failed">{t(STATUS_LABELS.failed)}</SelectItem>
            <SelectItem value="pending_review">{t(STATUS_LABELS.pending_review)}</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={type ?? ALL}
          onValueChange={(v) => {
            setType(v === ALL ? undefined : (v as LgpdRequestType));
            setPage(1);
          }}
        >
          <SelectTrigger
            aria-label={t("Tipo")}
            className="h-11 w-auto shrink-0 gap-2 rounded-full border-transparent bg-surface px-4 shadow-xs lg:h-9"
          >
            <SelectValue placeholder={t("Tipo: todos")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t("Tipo: todos")}</SelectItem>
            <SelectItem value="redact">{t(TYPE_LABELS.redact)}</SelectItem>
            <SelectItem value="data_request">{t(TYPE_LABELS.data_request)}</SelectItem>
            <SelectItem value="store_redact">{t(TYPE_LABELS.store_redact)}</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={slaBucket ?? ALL}
          onValueChange={(v) => {
            setSlaBucket(v === ALL ? undefined : (v as SlaBucket));
            setPage(1);
          }}
        >
          <SelectTrigger
            aria-label={t("Prazo")}
            className="h-11 w-auto shrink-0 gap-2 rounded-full border-transparent bg-surface px-4 shadow-xs lg:h-9"
          >
            <SelectValue placeholder={t("Prazo: todos")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t("Prazo: todos")}</SelectItem>
            <SelectItem value="overdue">{t(SLA_LABELS.overdue)}</SelectItem>
            <SelectItem value="critical">{t(SLA_LABELS.critical)}</SelectItem>
            <SelectItem value="warning">{t(SLA_LABELS.warning)}</SelectItem>
            <SelectItem value="ok">{SLA_LABELS.ok}</SelectItem>
          </SelectContent>
        </Select>

        {comFiltro && (
          <Button variant="ghost" size="sm" className="shrink-0" onClick={limparFiltros}>
            {t("Limpar filtros")}
          </Button>
        )}
      </div>

      {/* A contagem fica junto da tabela, não solta na ponta da fileira de filtros. */}
      {meta && meta.total > 0 ? (
        <p className="px-1 text-[13px] text-muted-foreground">
          {meta.total} {t(meta.total === 1 ? "solicitação" : "solicitações")}
        </p>
      ) : null}

      {/* Table */}
      <Card className="min-w-0 overflow-hidden">
        <Table className="max-md:block">
          <TableHeader className="max-md:hidden">
            <TableRow>
              <TableHead className="w-[90px]">ID</TableHead>
              <TableHead>{t("Tipo")}</TableHead>
              <TableHead>{t("Quem pediu")}</TableHead>
              <TableHead>{t("Recebido")}</TableHead>
              <TableHead>{t("Vence")}</TableHead>
              <TableHead>{t("Prazo")}</TableHead>
              <TableHead>{t("Situação")}</TableHead>
              <TableHead className="w-[60px]" />
            </TableRow>
          </TableHeader>
          <TableBody className="max-md:block">
            {q.isLoading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 8 }).map((__, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-7 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : q.isError ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center max-md:block">
                  <div className="flex flex-col items-center gap-2 py-8 text-sm text-muted-foreground">
                    <Warning size={24} weight="fill" className="text-error" aria-hidden />
                    <p>{t("Erro ao carregar solicitações.")}</p>
                    <Button size="sm" variant="outline" onClick={() => q.refetch()}>
                      {t("Tentar novamente")}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center max-md:block [&_p]:text-balance">
                  {/* O `EmptyState` traduz o que recebe. Com filtro ligado, a ação é tirar o filtro. */}
                  <EmptyState
                    icon={ShieldCheck}
                    headline="Nenhuma solicitação LGPD"
                    subcopy="Solicitações de dados e anonimizações aparecerão aqui."
                    primary={
                      comFiltro ? { label: t("Limpar filtros"), onClick: limparFiltros } : undefined
                    }
                  />
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => {
                const due = distanciaDoPrazo(r.due_at, t);
                const subject = r.external_customer_id
                  ? r.external_customer_id.slice(0, 16)
                  : r.contact_id
                    ? `ctt:${r.contact_id.slice(0, 8)}`
                    : "—";

                return (
                  <TableRow
                    key={r.id}
                    className="max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:px-4 max-md:py-2"
                  >
                    <TableCell className="font-mono text-xs text-muted-foreground max-md:hidden">
                      {r.id.slice(0, 8)}
                    </TableCell>
                    <TableCell className="max-md:p-0">
                      <Badge variant="secondary" className="text-xs whitespace-nowrap">
                        {t(TYPE_LABELS[r.request_type] ?? r.request_type)}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-[140px] truncate font-mono text-xs max-md:order-first max-md:max-w-none max-md:basis-full max-md:p-0">
                      {subject}
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap text-muted-foreground max-md:hidden">
                      {fmtRelative(r.received_at, t)}
                    </TableCell>
                    <TableCell
                      data-rotulo={t("Vence")}
                      className={`text-xs font-medium whitespace-nowrap max-md:p-0 max-md:before:mr-1.5 max-md:before:text-muted-foreground max-md:before:content-[attr(data-rotulo)] ${due.urgent ? "text-error" : "text-muted-foreground"}`}
                    >
                      {r.due_at ? (
                        <Badge
                          variant={due.urgent ? "error" : "neutral"}
                          className="text-xs whitespace-nowrap"
                        >
                          {due.label}
                        </Badge>
                      ) : (
                        due.label
                      )}
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      <Badge
                        variant={SLA_VARIANT[r.sla_bucket]}
                        className="text-xs whitespace-nowrap"
                      >
                        {t(SLA_LABELS[r.sla_bucket])}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-md:p-0">
                      <Badge
                        variant={STATUS_VARIANT[r.status]}
                        className="text-xs whitespace-nowrap"
                      >
                        {t(STATUS_LABELS[r.status] ?? r.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-md:ml-auto max-md:p-0">
                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="px-2 text-xs max-md:min-w-11 md:h-7"
                      >
                        <Link href={`${baseDoPedido}${r.id}`}>{t("Ver")}</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Pagination */}
      {meta && (meta.page > 1 || meta.has_more) && (
        <div className="flex items-center justify-between text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || q.isFetching}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {t("Anterior")}
          </Button>
          <span className="text-xs text-muted-foreground">
            {t("Página")} {meta.page}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!meta.has_more || q.isFetching}
            onClick={() => setPage((p) => p + 1)}
          >
            {t("Próxima")}
          </Button>
        </div>
      )}
    </div>
  );
}
