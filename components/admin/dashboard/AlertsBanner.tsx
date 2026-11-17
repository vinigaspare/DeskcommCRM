"use client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckCircle, Warning } from "@/lib/ui/icons";
import { AlertItem } from "./AlertItem";
import type { AlertItem as AlertItemType } from "@/app/api/v1/admin/dashboard/kpis/route";
import { useT } from "@/hooks/i18n/useT";

interface AlertsBannerProps {
  alerts: AlertItemType[];
}

export function AlertsBanner({ alerts }: AlertsBannerProps) {
  const t = useT();
  if (alerts.length === 0) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-5 sm:py-5">
          <CheckCircle className="h-5 w-5 text-success shrink-0" />
          <p className="text-[15px] leading-snug text-muted-foreground">
            {t("Nenhum alerta crítico no momento. Tudo certo!")}
          </p>
        </CardContent>
      </Card>
    );
  }

  const hasCritical = alerts.some((a) => a.severity === "critical");
  const visible = alerts.slice(0, 10);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="ds-titulo-de-cartao flex items-center gap-2">
          <Warning
            className={`h-4 w-4 ${hasCritical ? "text-error" : "text-warning"}`}
          />
          {t("Alertas ativos")}
          <span className="ml-auto whitespace-nowrap text-[13px] font-normal tracking-normal text-muted-foreground">
            {alerts.length} {alerts.length === 1 ? t("alerta") : t("alertas")}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-2 pt-0 sm:p-2 sm:pt-0">
        <div className="max-h-80 overflow-y-auto divide-y divide-border">
          {visible.map((alert) => (
            <AlertItem key={alert.id} alert={alert} />
          ))}
        </div>
        {alerts.length > 10 && (
          <p className="border-t border-border px-3 py-2 text-[13px] text-muted-foreground">
            +{alerts.length - 10} {t("alertas adicionais")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
