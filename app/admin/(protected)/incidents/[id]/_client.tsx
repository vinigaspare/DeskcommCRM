"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import Link from "next/link";
import { formatDistanceToNow, format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CaretLeft } from "@/lib/ui/icons";
import { useAdminIncident } from "@/hooks/useAdminIncident";
import { ResolveIncidentDialog } from "@/components/admin/incidents/ResolveIncidentDialog";
import type { IncidentSeverity, IncidentStatus } from "@/hooks/useAdminIncidents";
import { useT } from "@/hooks/i18n/useT";

// ---------------------------------------------------------------------------
// Badge helpers
// ---------------------------------------------------------------------------

const SEVERITY_VARIANTS: Record<IncidentSeverity, "error" | "warning" | "info"> = {
  critical: "error",
  warning: "warning",
  info: "info",
};

const SEVERITY_LABELS: Record<IncidentSeverity, string> = {
  critical: "Crítico",
  warning: "Atenção",
  info: "Info",
};

const STATUS_VARIANTS: Record<IncidentStatus, "neutral" | "info" | "success"> = {
  open: "neutral",
  acknowledged: "info",
  resolved: "success",
};

const STATUS_LABELS: Record<IncidentStatus, string> = {
  open: "Aberto",
  acknowledged: "Reconhecido",
  resolved: "Resolvido",
};

// ---------------------------------------------------------------------------
// Client component
// ---------------------------------------------------------------------------

interface IncidentDetailClientProps {
  id: string;
}

export function IncidentDetailClient({ id }: IncidentDetailClientProps) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const { data, isLoading, error } = useAdminIncident(id);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  if (error || !data?.data) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center text-muted-foreground">
        <p className="text-sm font-medium">{t("Incidente não encontrado")}</p>
        <Button asChild variant="outline" size="sm">
          <Link href="/admin/incidents">
            <CaretLeft size={14} aria-hidden />
            {t("Voltar")}
          </Link>
        </Button>
      </Card>
    );
  }

  const incident = data.data;
  const severity = incident.severity as IncidentSeverity;
  const status = incident.status as IncidentStatus;

  return (
    <div className="space-y-6">
      {/* Back link */}
      <div>
        <Link
          href="/admin/incidents"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <CaretLeft size={14} aria-hidden />
          {t("Incidentes")}
        </Link>
      </div>

      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="ds-titulo-de-tela break-all font-mono">
            {incident.type}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={SEVERITY_VARIANTS[severity]} className="whitespace-nowrap">
              {t(SEVERITY_LABELS[severity])}
            </Badge>
            <Badge variant={STATUS_VARIANTS[status]} className="whitespace-nowrap">
              {t(STATUS_LABELS[status])}
            </Badge>
            {incident.tenant && (
              <Badge variant="neutral" className="whitespace-nowrap font-mono text-xs">
                {incident.tenant.slug}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Criado")}{" "}
            {formatDistanceToNow(new Date(incident.created_at), {
              addSuffix: true,
              locale: localeDaData,
            })}
            {" · "}
            {format(new Date(incident.created_at), "dd/MM/yyyy HH:mm", {
              locale: localeDaData,
            })}
          </p>
        </div>

        {status !== "resolved" && (
          <div className="shrink-0">
            <ResolveIncidentDialog incidentId={id} />
          </div>
        )}
      </div>

      {/* 2-col layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Payload JSON viewer */}
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="ds-titulo-de-cartao">Payload</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="max-h-80 overflow-auto rounded-lg bg-surface-elevated p-4 text-xs leading-relaxed">
              {JSON.stringify(incident.payload, null, 2)}
            </pre>
          </CardContent>
        </Card>

        {/* Audit timeline */}
        <Card>
          <CardHeader>
            <CardTitle className="ds-titulo-de-cartao">Audit Trail</CardTitle>
          </CardHeader>
          <CardContent>
            {incident.audit_trail.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("Nenhuma entrada de auditoria encontrada.")}
              </p>
            ) : (
              <div className="space-y-3 max-h-80 overflow-auto pr-1">
                {incident.audit_trail.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2 text-xs"
                  >
                    <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60 mt-1.5" />
                    <div className="min-w-0 flex-1">
                      <span className="font-mono text-muted-foreground">
                        {entry.action}
                      </span>
                      <span className="ml-2 text-muted-foreground">
                        {format(new Date(entry.created_at), "dd/MM HH:mm:ss", {
                          locale: localeDaData,
                        })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Resolution note (if resolved) */}
      {status === "resolved" && incident.resolution_note && (
        <Card>
          <CardHeader>
            <CardTitle className="ds-titulo-de-cartao">{t("Resolução")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-sm text-foreground whitespace-pre-wrap">
              {incident.resolution_note}
            </p>
            {incident.resolved_at && (
              <p className="text-xs text-muted-foreground">
                {t("Resolvido em")}{" "}
                {format(new Date(incident.resolved_at), "dd/MM/yyyy HH:mm", {
                  locale: localeDaData,
                })}
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
