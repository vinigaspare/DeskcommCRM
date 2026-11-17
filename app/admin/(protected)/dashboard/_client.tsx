"use client";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { KPICards } from "@/components/admin/dashboard/KPICards";
import { AlertsBanner } from "@/components/admin/dashboard/AlertsBanner";
import { useAdminDashboardKPIs } from "@/hooks/useAdminDashboardKPIs";
import { useT } from "@/hooks/i18n/useT";

function AlertsSkeleton() {
  return (
    <Card>
      <CardContent className="space-y-3 py-5 sm:py-5">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </CardContent>
    </Card>
  );
}

export function DashboardClient() {
  const t = useT();
  // Os alertas chegam pela consulta dos KPIs, que se atualiza a cada 30
  // segundos (`useAdminDashboardKPIs`). Não há assinatura de canal aqui: um
  // canal de broadcast aberto mostraria na tela o que qualquer um publicasse.
  const { data, isLoading } = useAdminDashboardKPIs();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="ds-titulo-de-tela">{t("Painel")}</h1>
        <p className="mt-1.5 text-[15px] leading-snug text-muted-foreground">
          {t("Todas as empresas. Atualiza a cada 30 segundos.")}
        </p>
      </div>

      {isLoading || !data ? (
        <>
          <KPICards />
          <AlertsSkeleton />
        </>
      ) : (
        <>
          <KPICards kpis={data} />
          <AlertsBanner alerts={data.alerts} />
        </>
      )}
    </div>
  );
}
