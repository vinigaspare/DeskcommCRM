"use client";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty/EmptyState";
import { useTenantAgent } from "@/hooks/useTenantAgent";
import { ArrowsClockwise, Robot } from "@/lib/ui/icons";
import { useT } from "@/hooks/i18n/useT";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface TenantAgentClientProps {
  id: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TenantAgentClient({ id }: TenantAgentClientProps) {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  const { data, isLoading, isError, isFetching, dataUpdatedAt } = useTenantAgent(id);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-6 w-28 rounded-md" />
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
    );
  }

  if (isError || !data?.data) {
    return (
      <div role="alert" className="rounded-xl bg-error-bg px-6 py-10 text-center text-[15px] leading-snug text-error-fg">
        {t("Não foi possível carregar o agente da empresa. Tente recarregar a página.")}
      </div>
    );
  }

  const agentes = data.data.agents;
  const atualizadoEm = dataUpdatedAt
    ? new Intl.DateTimeFormat(tagDoIdioma, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(new Date(dataUpdatedAt))
    : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="ds-titulo-de-cartao">
          {t("Agente")}
        </h2>
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          {isFetching && <ArrowsClockwise size={13} className="animate-spin" aria-hidden />}
          {atualizadoEm && (
            <span>
              {t("Atualizado às")} {atualizadoEm}
            </span>
          )}
        </div>
      </div>

      {agentes.length === 0 ? (
        <Card>
          <EmptyState icon={Robot} headline="Nenhum agente publicado" />
        </Card>
      ) : (
        <ul className="space-y-3">
          {agentes.map((agente) => (
            <li key={agente.id} className="rounded-xl bg-surface p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="ds-titulo-de-cartao min-w-0 break-words">{agente.name}</span>
                <Badge variant={agente.is_active ? "success" : "neutral"} className="whitespace-nowrap">
                  {agente.is_active ? t("Ativo") : t("Inativo")}
                </Badge>
              </div>

              <dl className="mt-3 grid grid-cols-1 gap-3 text-[15px] sm:grid-cols-3">
                <div>
                  <dt className="text-[13px] text-muted-foreground">{t("Tipo")}</dt>
                  <dd className="mt-0.5 break-words">{agente.kind}</dd>
                </div>
                <div>
                  <dt className="text-[13px] text-muted-foreground">
                    {t("Versão publicada")}
                  </dt>
                  <dd className="mt-0.5 break-words">
                    {agente.published_version
                      ? `v${agente.published_version.version_number} · ${agente.published_version.provider} · ${agente.published_version.model}`
                      : t("Nenhum agente publicado")}
                  </dd>
                </div>
                <div>
                  <dt className="text-[13px] text-muted-foreground">
                    {t("Publicado em")}
                  </dt>
                  <dd className="mt-0.5 break-words">
                    {agente.published_version?.published_at
                      ? new Intl.DateTimeFormat(tagDoIdioma, {
                          dateStyle: "short",
                          timeStyle: "short",
                        }).format(new Date(agente.published_version.published_at))
                      : "—"}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
