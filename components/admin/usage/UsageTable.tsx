"use client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty/EmptyState";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ChartBar } from "@/lib/ui/icons";
import type { UsageTenantRow } from "@/app/api/v1/admin/usage/route";
import type { UsageRange } from "@/hooks/useAdminUsage";
import { formatCentsUSD } from "@/lib/money";
import { useT } from "@/hooks/i18n/useT";

// ---------------------------------------------------------------------------
// Formatters
// ---------------------------------------------------------------------------

// DÓLAR: o número é `llm_calls.cost_cents`, e `pricing.ts` cota o provedor em USD.
const fmtUSD = formatCentsUSD;

function fmtNum(n: number): string {
  return n.toLocaleString("pt-BR");
}

// ---------------------------------------------------------------------------
// CSV export
// ---------------------------------------------------------------------------

function exportCSV(tenants: UsageTenantRow[], range: UsageRange): void {
  const headers = [
    "organization_id",
    "tenant",
    "slug",
    "agente",
    "mensagens",
    "conversas",
    "invocacoes_ai",
    "tokens",
    "custo_reais",
  ];

  const rows = tenants.map((t) => [
    t.organization_id,
    `"${t.tenant_name.replace(/"/g, '""')}"`,
    t.tenant_slug,
    t.agent_name ? `"${t.agent_name.replace(/"/g, '""')}"` : "",
    t.messages_count,
    t.conversations_count,
    t.ai_invocations_count,
    t.ai_tokens_total,
    (t.ai_cost_cents / 100).toFixed(2),
  ]);

  const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `usage-${range}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface UsageTableProps {
  tenants: UsageTenantRow[];
  range: UsageRange;
}

export function UsageTable({ tenants, range }: UsageTableProps) {
  const t = useT();
  if (tenants.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={ChartBar}
          headline="Nenhuma empresa encontrada"
          subcopy="Não há dados de uso no período selecionado."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="ds-titulo-de-cartao">{t("Uso por tenant")}</h2>
        <Button
          variant="outline"
          onClick={() => exportCSV(tenants, range)}
        >
          {t("Exportar CSV")}
        </Button>
      </div>

      <Card className="overflow-hidden px-1 py-1 sm:px-2">
        <Table className="min-w-[820px]">
          <TableHeader>
            <TableRow>
              <TableHead>Tenant</TableHead>
              <TableHead>{t("Agente")}</TableHead>
              <TableHead numerico>{t("Mensagens")}</TableHead>
              <TableHead numerico>{t("Conversas")}</TableHead>
              <TableHead numerico>{t("Invoc. AI")}</TableHead>
              <TableHead numerico>Tokens</TableHead>
              <TableHead numerico>{t("Custo AI")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tenants.map((row) => (
              <TableRow key={row.organization_id}>
                <TableCell>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">{row.tenant_name}</span>
                    <Badge variant="neutral" className="w-fit whitespace-nowrap font-mono">
                      {row.tenant_slug}
                    </Badge>
                  </div>
                </TableCell>
                <TableCell className="text-sm">
                  {row.agent_name ?? (
                    <span className="text-muted-foreground">{t("Nenhum agente publicado")}</span>
                  )}
                </TableCell>
                <TableCell numerico>
                  {fmtNum(row.messages_count)}
                </TableCell>
                <TableCell numerico>
                  {fmtNum(row.conversations_count)}
                </TableCell>
                <TableCell numerico>
                  {fmtNum(row.ai_invocations_count)}
                </TableCell>
                <TableCell numerico>
                  {fmtNum(row.ai_tokens_total)}
                </TableCell>
                <TableCell numerico className="font-medium">
                  {fmtUSD(row.ai_cost_cents)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
