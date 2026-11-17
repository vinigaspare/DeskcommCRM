"use client";
import { Skeleton } from "@/components/ui/skeleton";
import { useTenantDetail } from "@/hooks/useTenantDetail";
import { TenantOverview } from "@/components/admin/tenants/TenantOverview";
import { TenantActions } from "@/components/admin/tenants/TenantActions";
import { SuspendedBanner } from "@/components/admin/tenants/SuspendedBanner";
import { TenantMembers } from "@/components/admin/tenants/TenantMembers";
import { TenantAgencia } from "@/components/admin/tenants/TenantAgencia";
import { useT } from "@/hooks/i18n/useT";

interface TenantOverviewClientProps {
  id: string;
  cobrancaLigada?: boolean;
}

export function TenantOverviewClient({ id, cobrancaLigada = false }: TenantOverviewClientProps) {
  const t = useT();
  const { data, isLoading, isError } = useTenantDetail(id);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-72 w-full rounded-xl" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !data?.data) {
    return (
      <div role="alert" className="rounded-xl bg-error-bg px-6 py-10 text-center text-[15px] leading-snug text-error-fg">
        {t("Não foi possível carregar os dados da empresa. Tente recarregar a página.")}
      </div>
    );
  }

  const { organization, counts, integrations } = data.data;

  return (
    <div className="space-y-6">
      {organization.status === "suspended" && organization.suspended_at && (
        <SuspendedBanner suspendedAt={organization.suspended_at} />
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-6">
          <TenantOverview
            organization={organization}
            counts={counts}
            integrations={integrations}
            cobrancaLigada={cobrancaLigada}
          />
          <TenantMembers
            organizationId={organization.id}
            readOnly={organization.status === "redacted"}
          />
        </div>
        <div className="space-y-6">
          <TenantActions organization={organization} counts={counts} />
          <TenantAgencia organizationId={organization.id} readOnly={organization.status === "redacted"} />
        </div>
      </div>
    </div>
  );
}
