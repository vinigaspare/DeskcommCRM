"use client";
import Link from "next/link";
import { Warning } from "@/lib/ui/icons";
import type { AdminLgpdRequest } from "@/hooks/useAdminLGPDRequests";
import { useT } from "@/hooks/i18n/useT";
import { diasAtePrazo } from "@/lib/lgpd/sla";

interface LgpdRiskBannerProps {
  requests: AdminLgpdRequest[];
}

const TERMINAL_STATUSES = new Set(["completed", "failed"]);

export interface EmpresaAguardando {
  id: string;
  empresa: string | null;
  /** Dias até o prazo de 15 dias; negativo quando já venceu. */
  dias: number | null;
}

/**
 * Pedidos de anonimizar a empresa inteira que esperam o administrador da
 * instalação (lib/lgpd/aprovacao-da-plataforma.ts), do mais urgente ao menos.
 * Sem este aviso o pedido ficaria parado sem ninguém saber que é a vez dele.
 */
export function empresasAguardandoAprovacao(
  requests: AdminLgpdRequest[],
  agora: Date,
): EmpresaAguardando[] {
  return requests
    .filter((r) => r.request_type === "store_redact" && r.status === "received")
    .map((r) => ({
      id: r.id,
      empresa: r.tenant_name,
      dias: r.due_at ? diasAtePrazo(r.due_at, agora) : null,
    }))
    .sort((a, b) => (a.dias ?? Number.POSITIVE_INFINITY) - (b.dias ?? Number.POSITIVE_INFINITY));
}

export function LgpdRiskBanner({ requests }: LgpdRiskBannerProps) {
  const t = useT();
  const active = requests.filter((r) => !TERMINAL_STATUSES.has(r.status));
  const critical = active.filter((r) => r.risk_level === "expired" || r.risk_level === "at_risk");
  const aguardando = empresasAguardandoAprovacao(requests, new Date());

  if (critical.length === 0 && aguardando.length === 0) return null;

  const count = critical.length;

  return (
    <div className="sticky top-0 z-10 space-y-3">
      {aguardando.length > 0 && <AvisoDeEmpresaAguardando aguardando={aguardando} />}
      {count > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-error-bg px-4 py-3 text-sm text-error-fg shadow-sm"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Warning size={18} weight="fill" className="shrink-0 text-error" aria-hidden />
            <span>
              <strong>{count}</strong>{" "}
              {count === 1
                ? t("solicitação vencendo em menos de 24h ou já vencida")
                : t("solicitações vencendo em menos de 24h ou já vencidas")}
              {" — "}
              {t("ação imediata requerida.")}
            </span>
          </div>
          <Link
            href="/admin/lgpd?risk_level=expired"
            className="shrink-0 text-xs font-medium underline underline-offset-2 hover:opacity-80"
          >
            {t("Ver detalhes")}
          </Link>
        </div>
      )}
    </div>
  );
}

function prazoEmTexto(dias: number | null, t: (texto: string) => string): string {
  if (dias === null) return t("sem prazo definido");
  if (dias > 0) return `${dias}d ${t("restantes")}`;
  if (dias === 0) return t("vence hoje");
  return `${Math.abs(dias)}d ${t("em atraso")}`;
}

function AvisoDeEmpresaAguardando({ aguardando }: { aguardando: EmpresaAguardando[] }) {
  const t = useT();
  const primeiro = aguardando[0];
  if (!primeiro) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-warning-bg px-4 py-3 text-sm text-warning-fg shadow-sm"
    >
      <div className="flex min-w-0 items-center gap-3">
        <Warning size={18} weight="fill" className="shrink-0 text-warning" aria-hidden />
        <span>
          {aguardando.length === 1
            ? t("1 pedido de anonimizar uma empresa inteira aguarda a sua aprovação")
            : `${aguardando.length} ${t("pedidos de anonimizar uma empresa inteira aguardam a sua aprovação")}`}
          {" · "}
          {primeiro.empresa ? `${primeiro.empresa}: ` : ""}
          {prazoEmTexto(primeiro.dias, t)}
        </span>
      </div>
      <Link
        href={`/admin/lgpd/requests/${primeiro.id}`}
        className="shrink-0 text-xs font-medium underline underline-offset-2 hover:opacity-80"
      >
        {t("Revisar e aprovar")}
      </Link>
    </div>
  );
}
