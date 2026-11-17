"use client";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { WifiSlash, Scales, ChartBar, Clock, Warning } from "@/lib/ui/icons";
import type { AlertItem as AlertItemType, AlertKind } from "@/app/api/v1/admin/dashboard/kpis/route";
import type { ElementType } from "react";
import { useT } from "@/hooks/i18n/useT";

const KIND_ICONS: Record<AlertKind, ElementType> = {
  waha_ban: WifiSlash,
  lgpd_at_risk: Scales,
  ai_budget: ChartBar,
  tenant_pending_overflow: Clock,
};

const KIND_LABELS: Record<AlertKind, string> = {
  waha_ban: "WAHA",
  lgpd_at_risk: "LGPD",
  ai_budget: "IA Budget",
  tenant_pending_overflow: "Overflow",
};

interface AlertItemProps {
  alert: AlertItemType;
}

export function AlertItem({ alert }: AlertItemProps) {
  const t = useT();
  const router = useRouter();
  const Icon = KIND_ICONS[alert.kind] ?? Warning;
  const kindLabel = t(KIND_LABELS[alert.kind] ?? alert.kind);

  const severityVariant =
    alert.severity === "critical"
      ? "error"
      : alert.severity === "warning"
        ? "warning"
        : "neutral";

  const severityLabel =
    alert.severity === "critical"
      ? t("Crítico")
      : alert.severity === "warning"
        ? t("Atenção")
        : t("Info");

  return (
    <button
      type="button"
      onClick={() => router.push(alert.link)}
      className="flex min-h-11 w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left text-[15px] transition-colors duration-fast hover:bg-surface-elevated focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate font-medium">{alert.tenant_name}</span>
          <Badge variant={severityVariant} className="shrink-0 whitespace-nowrap">
            {severityLabel}
          </Badge>
          <Badge variant="neutral" className="shrink-0 whitespace-nowrap">
            {kindLabel}
          </Badge>
        </div>
        <p className="text-[13px] leading-snug text-muted-foreground">{alert.message}</p>
      </div>
    </button>
  );
}
