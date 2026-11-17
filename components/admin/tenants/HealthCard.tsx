"use client";

import type { ReactNode } from "react";
import type { HealthStatus } from "@/app/api/v1/admin/tenants/[id]/health/route";
import { useT } from "@/hooks/i18n/useT";
import { Badge } from "@/components/ui/badge";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface HealthCardDetail {
  label: string;
  value: ReactNode;
}

export interface HealthCardProps {
  title: string;
  status: HealthStatus;
  icon: ReactNode;
  primaryValue: ReactNode;
  details?: HealthCardDetail[];
  lastUpdated?: string;
}

// ---------------------------------------------------------------------------
// Status palette
// ---------------------------------------------------------------------------

// Base E: o estado aparece no selo e no ponto, não mais na borda grossa do
// cartão (cartão é branco, sem borda, com sombra).
const STATUS_BADGE: Record<HealthStatus, "success" | "warning" | "error"> = {
  ok: "success",
  warning: "warning",
  critical: "error",
};

const STATUS_LABEL: Record<HealthStatus, string> = {
  ok: "OK",
  warning: "Atenção",
  critical: "Crítico",
};

const STATUS_DOT: Record<HealthStatus, string> = {
  ok: "bg-success",
  warning: "bg-warning",
  critical: "bg-error",
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function HealthCard({
  title,
  status,
  icon,
  primaryValue,
  details,
  lastUpdated,
}: HealthCardProps) {
  const t = useT();
  const isCritical = status === "critical";

  return (
    <div className="flex flex-col gap-4 rounded-xl bg-surface p-4 shadow-sm sm:p-5" data-estado-de-saude={status}>
      {/* Header row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
          <span className="w-5 h-5 shrink-0" aria-hidden>
            {icon}
          </span>
          <span className="truncate text-[15px] font-medium leading-snug text-foreground">
            {title}
          </span>
        </div>

        {/* Status badge + pulse */}
        <div className="flex items-center gap-1.5">
          {isCritical && (
            <span className="relative flex h-2 w-2" aria-hidden>
              <span
                className={[
                  "animate-ping absolute inline-flex h-full w-full rounded-full opacity-75",
                  STATUS_DOT[status],
                ].join(" ")}
              />
              <span
                className={[
                  "relative inline-flex rounded-full h-2 w-2",
                  STATUS_DOT[status],
                ].join(" ")}
              />
            </span>
          )}
          <Badge variant={STATUS_BADGE[status]} className="whitespace-nowrap">
            {t(STATUS_LABEL[status])}
          </Badge>
        </div>
      </div>

      {/* Primary value */}
      <div className="ds-numero-medio text-foreground">
        {primaryValue}
      </div>

      {/* Details */}
      {details && details.length > 0 && (
        <div className="space-y-1.5 border-t border-border pt-3">
          {details.map((d) => (
            <div
              key={d.label}
              className="flex items-baseline justify-between gap-3 text-sm"
            >
              <span className="whitespace-nowrap text-[13px] text-muted-foreground">
                {d.label}
              </span>
              <span className="min-w-0 break-words text-right text-[13px] font-medium">{d.value}</span>
            </div>
          ))}
        </div>
      )}

      {/* Last updated */}
      {lastUpdated && (
        <p className="mt-auto text-[13px] text-muted-foreground">
          {lastUpdated}
        </p>
      )}
    </div>
  );
}
