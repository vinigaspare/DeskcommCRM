"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import type { Locale } from "date-fns";
import Link from "next/link";
import { formatDistanceToNow, format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CaretLeft } from "@/lib/ui/icons";
import { useAdminAuditEntry } from "@/hooks/useAdminAuditEntry";
import { useT } from "@/hooks/i18n/useT";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function maskEmail(email: string | null | undefined): string {
  if (!email) return "—";
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  const first = local[0] ?? "";
  const masked = `${first}${"*".repeat(Math.min(local.length - 1, 4))}`;
  return `${masked}@${domain}`;
}

function formatDate(iso: string, locale: Locale): string {
  try {
    return format(new Date(iso), "dd/MM/yyyy HH:mm:ss", { locale: locale });
  } catch {
    return iso;
  }
}

function relativeDate(iso: string, locale: Locale): string {
  try {
    return formatDistanceToNow(new Date(iso), { addSuffix: true, locale: locale });
  } catch {
    return iso;
  }
}

/** Resolve a deep-link URL for known resource types */
function resourceDeepLink(
  resourceType: string | null | undefined,
  resourceId: string | null | undefined,
): string | null {
  if (!resourceType || !resourceId) return null;
  switch (resourceType) {
    case "conversation":
      return `/admin/inbox/${resourceId}`;
    case "organization":
      return `/admin/tenants/${resourceId}`;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface AuditDetailClientProps {
  entryId: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function AuditDetailClient({ entryId }: AuditDetailClientProps) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const { data, isLoading, isError } = useAdminAuditEntry(entryId);
  const detail = data?.data;

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-96 rounded-xl" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      </div>
    );
  }

  if (isError || !detail) {
    return (
      <Card className="px-6 py-10 text-center text-sm text-destructive">
        {t("Entrada de audit não encontrada.")}
      </Card>
    );
  }

  const { entry, tenant, actor } = detail;
  const deepLink = resourceDeepLink(entry.resource_type, entry.resource_id);

  return (
    <div className="space-y-6">
      {/* Back */}
      <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2">
        <Link href="/admin/audit">
          <CaretLeft size={14} aria-hidden />
          {t("Histórico de ações")}
        </Link>
      </Button>

      {/* Header */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="ds-titulo-de-tela min-w-0 break-all font-mono">{entry.action}</h1>
          {tenant && (
            <Badge variant="neutral" className="whitespace-nowrap font-mono text-xs">
              {tenant.slug}
            </Badge>
          )}
          {entry.acting_as_platform_admin && (
            <Badge variant="warning" className="whitespace-nowrap text-xs">
              Platform Admin
            </Badge>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {formatDate(entry.created_at, localeDaData)}&nbsp;·&nbsp;{relativeDate(entry.created_at, localeDaData)}
        </p>
      </div>

      {/* Body — 2 columns */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Metadata JSON viewer */}
        <div className="min-w-0 space-y-4">
          <Card className="space-y-3 p-4 sm:p-5">
            <h2 className="ds-titulo-de-cartao">Metadata</h2>
            <pre className="max-h-96 overflow-auto rounded-lg bg-surface-elevated p-4 text-xs leading-relaxed">
              {JSON.stringify(entry.metadata, null, 2)}
            </pre>
          </Card>

          {/* Extra entry fields */}
          <Card className="space-y-2 p-4 text-sm sm:p-5">
            <h2 className="ds-titulo-de-cartao">{t("Detalhes")}</h2>
            <Row label="Request ID" value={entry.request_id ?? "—"} mono />
            <Row label="Resource Type" value={entry.resource_type ?? "—"} />
            <Row label="Resource ID" value={entry.resource_id ?? "—"} mono />
            <Row label="Bypassed RLS" value={entry.bypassed_rls ? t("Sim") : t("Não")} />
            <Row label="Actor IP" value={entry.actor_ip ?? "—"} mono />
            <Row
              label="User Agent"
              value={entry.actor_user_agent ?? "—"}
              truncate
            />
          </Card>
        </div>

        {/* Right sidebar: actor + tenant + resource link */}
        <div className="min-w-0 space-y-4">
          {/* Actor card */}
          <Card className="space-y-2 p-4 sm:p-5">
            <h2 className="ds-titulo-de-cartao">Actor</h2>
            {actor ? (
              <div className="space-y-1 text-sm">
                <Row label="User ID" value={actor.id} mono />
                <Row label="Email" value={maskEmail(actor.email)} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {entry.actor_user_id
                  ? `ID: ${entry.actor_user_id}`
                  : t("Sem actor registrado")}
              </p>
            )}
          </Card>

          {/* Tenant card */}
          {tenant && (
            <Card className="space-y-2 p-4 sm:p-5">
              <h2 className="ds-titulo-de-cartao">Tenant</h2>
              <div className="space-y-1 text-sm">
                <Row label={t("Nome")} value={tenant.display_name} />
                <Row label="Slug" value={tenant.slug} mono />
                <Row label={t("Status")} value={tenant.status} />
              </div>
              <Button asChild variant="outline" size="sm" className="mt-2">
                <Link href={`/admin/tenants/${tenant.id}`}>
                  {t("Ver empresa")}
                </Link>
              </Button>
            </Card>
          )}

          {/* Resource deep link */}
          {deepLink && (
            <Card className="p-4 sm:p-5">
              <h2 className="ds-titulo-de-cartao mb-2">{t("Recurso")}</h2>
              <p className="text-sm text-muted-foreground mb-3">
                {entry.resource_type}&nbsp;·&nbsp;
                <span className="font-mono">{entry.resource_id}</span>
              </p>
              <Button asChild variant="outline" size="sm">
                <Link href={deepLink}>
                  {t("Abrir recurso")}
                </Link>
              </Button>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Row helper
// ---------------------------------------------------------------------------

function Row({
  label,
  value,
  mono,
  truncate,
}: {
  label: string;
  value: string;
  mono?: boolean;
  truncate?: boolean;
}) {
  return (
    <div className="flex gap-2">
      <span className="w-28 shrink-0 text-muted-foreground">{label}</span>
      <span
        className={`flex-1 break-all ${mono ? "font-mono" : ""} ${truncate ? "truncate" : ""}`}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}
