"use client";
import { Badge } from "@/components/ui/badge";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { Buildings, Clock, WifiSlash, Scales, ChartBar } from "@/lib/ui/icons";
import type { DashboardKPIs } from "@/app/api/v1/admin/dashboard/kpis/route";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import { useT } from "@/hooks/i18n/useT";

interface KPICardProps {
  label: string;
  /** Sem valor (`undefined`) o cartão mostra o esqueleto no lugar do número. */
  value: number | undefined;
  subtitle: string;
  Icon: PhosphorIcon;
  accent?: boolean;
  danger?: boolean;
}

/**
 * Base E: o número em `CartaoDeNumero`. O alerta saiu da cor do número e foi
 * para o selo ("Atenção" em âmbar, "Crítico" em vermelho), como no Radar.
 * A altura mínima é a mesma com e sem dado, para a tela não pular quando a
 * leitura chega.
 */
function KPICard({ label, value, subtitle, Icon, accent, danger }: KPICardProps) {
  const t = useT();
  return (
    <CartaoDeNumero
      className="min-h-[10.5rem]"
      rotulo={label}
      icone={Icon}
      valor={value === undefined ? "" : value.toLocaleString("pt-BR")}
      carregando={value === undefined}
      apoio={subtitle}
      selo={
        danger ? (
          <Badge variant="error" className="whitespace-nowrap">
            {t("Crítico")}
          </Badge>
        ) : accent ? (
          <Badge variant="warning" className="whitespace-nowrap">
            {t("Atenção")}
          </Badge>
        ) : undefined
      }
    />
  );
}

interface KPICardsProps {
  /** Sem `kpis` a grade desenha os cinco cartões em esqueleto. */
  kpis?: DashboardKPIs;
}

export function KPICards({ kpis }: KPICardsProps) {
  const t = useT();
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-5">
      <KPICard
        label={t("Tenants Ativos")}
        value={kpis?.tenants_active}
        subtitle={t("organizações ativas")}
        Icon={Buildings}
      />
      <KPICard
        label={t("Pendentes >10min")}
        value={kpis?.conv_pending_10min}
        subtitle={t("conversas sem resposta")}
        Icon={Clock}
        accent={(kpis?.conv_pending_10min ?? 0) > 0}
      />
      <KPICard
        // SEM `t()`, e não é esquecimento: "Alertas WAHA" é nome próprio, e o
        // espanhol seria idêntico — a entrada no dicionário não mudaria uma
        // letra na tela. O que ela mudaria é a superfície: `lint:channels`
        // proíbe nomear o provider fora de `lib/channels/`, este arquivo já é
        // dívida DECLARADA (issue #118) e o dicionário não era. Traduzir aqui
        // espalharia o acoplamento para um arquivo novo em troca de nada.
        //
        // Quando o rótulo virar neutro de canal (Fase 3a, junto do seletor de
        // canal), ele passa a ter tradução de verdade e volta para `t()`.
        label="Alertas WAHA"
        value={kpis?.waha_ban_alerts}
        subtitle={t("sessões com problema")}
        Icon={WifiSlash}
        accent={(kpis?.waha_ban_alerts ?? 0) > 0}
      />
      <KPICard
        label={t("LGPD em Risco")}
        value={kpis?.lgpd_at_risk}
        subtitle={t("requisições próximas do prazo")}
        Icon={Scales}
        danger={(kpis?.lgpd_at_risk ?? 0) > 0}
      />
      {/* "acumulado", e não "no mês": o número vem de
          `ai_budgets.current_month_consumed_cents`, um contador que o gatilho
          soma sem olhar a data e que nada zera — ele é o gasto desde a
          instalação. O rótulo antigo dizia "uso ≥80%" sobre um teto MENSAL, e a
          divergência cresce com o tempo. Ver o comentário do cálculo em
          `app/api/v1/admin/dashboard/kpis/route.ts`. */}
      <KPICard
        label={t("Budgets IA")}
        value={kpis?.ai_budget_warnings}
        subtitle={t("tenants com gasto acumulado ≥80% do teto")}
        Icon={ChartBar}
        accent={(kpis?.ai_budget_warnings ?? 0) > 0}
      />
    </div>
  );
}
