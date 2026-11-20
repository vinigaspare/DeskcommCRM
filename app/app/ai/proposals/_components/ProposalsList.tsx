"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import type { Locale } from "date-fns";
import { useState } from "react";
import { formatDistanceToNowStrict } from "date-fns";

import { EmptyState } from "@/components/empty/EmptyState";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useProposals,
  useDecidirProposta,
  type DecisaoPassada,
  type PropostaPendente,
} from "@/hooks/leads/useProposals";
import { Check, Checks, Lightbulb, Sparkle, X } from "@/lib/ui/icons";
import { useT } from "@/hooks/i18n/useT";

function quando(iso: string, locale: Locale): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return formatDistanceToNowStrict(d, { addSuffix: true, locale: locale });
}

export function ProposalsList({ canDecide }: { canDecide: boolean }) {
  const t = useT();
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const { data, isLoading } = useProposals();
  const decidir = useDecidirProposta();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <Tabs value={tab} onValueChange={(v) => setTab(v as "pending" | "history")}>
        <TabsList>
          {/* "Aguardando" e "Decididas", com o contador em pílula azul e não
              entre parênteses (desenho de Sugestões da IA). */}
          <TabsTrigger value="pending">
            {t("Aguardando")}
            {data ? (
              <span className="ml-1.5 rounded-full bg-accent-50 px-1.5 text-xs font-semibold text-accent-700 tabular-nums">
                {data.pending.length}
              </span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="history">{t("Decididas")}</TabsTrigger>
        </TabsList>
        {/* As abas só filtram a lista de baixo. Os painéis vazios existem para o `aria-controls` de cada aba apontar para um elemento de verdade. */}
        <TabsContent value="pending" forceMount hidden />
        <TabsContent value="history" forceMount hidden />
      </Tabs>

      {isLoading ? (
        // Dois cartões na altura de uma sugestão: a lista não pula quando chega.
        <ul aria-busy className="flex flex-col gap-3" data-testid="sugestoes-carregando">
          <li className="ds-esqueleto h-[196px] rounded-xl" />
          <li className="ds-esqueleto h-[196px] rounded-xl" />
        </ul>
      ) : tab === "pending" ? (
        <Pendentes
          itens={data?.pending ?? []}
          canDecide={canDecide}
          pending={decidir.isPending}
          onDecidir={(leadId, decision, seq) => decidir.mutate({ leadId, decision, seq })}
        />
      ) : (
        <Historico itens={data?.history ?? []} />
      )}
    </div>
  );
}

function Pendentes({
  itens,
  canDecide,
  pending,
  onDecidir,
}: {
  itens: PropostaPendente[];
  canDecide: boolean;
  pending: boolean;
  onDecidir: (leadId: string, decision: "approve" | "dismiss", seq: number) => void;
}) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  if (itens.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={Lightbulb}
          headline={t("Nenhuma sugestão esperando você")}
          subcopy={t(
            "Quando a IA sugerir um próximo passo, ele aparece aqui e sai daqui assim que você decidir.",
          )}
        />
      </Card>
    );
  }

  return (
    <ul className="flex flex-col gap-3" data-testid="sugestoes-pendentes">
      {itens.map((p) => (
        <li key={`${p.lead_id}-${p.seq}`} data-testid="sugestao">
          <Card className="flex flex-col gap-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-3">
              <AvatarDoContato nome={p.contact_name ?? p.lead_title} />
              <div className="min-w-0 flex-1 basis-40">
                <p className="ds-titulo-de-cartao truncate">{p.lead_title}</p>
                {p.contact_name ? (
                  <p className="truncate text-sm text-muted-foreground">{p.contact_name}</p>
                ) : null}
              </div>
              {p.stage_name ? (
                <Badge variant="neutral" className="whitespace-nowrap">
                  {p.stage_name}
                </Badge>
              ) : null}
              {/* Há quanto tempo espera é a informação que decide a ORDEM de quem
                  olha: fica na linha do título, não escondida embaixo. */}
              <span className="text-xs whitespace-nowrap text-muted-foreground">
                {t("sugerida")} {quando(p.proposed_at, localeDaData)}
              </span>
            </div>

            <div className="flex gap-3 rounded-xl bg-accent-soft p-4">
              <Sparkle size={20} aria-hidden className="mt-0.5 shrink-0 text-accent-500" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-accent">{t("O que a IA sugere")}</p>
                <p className="mt-1 text-[15px] leading-snug break-words lg:text-sm">
                  {p.next_action}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                className="max-md:flex-1"
                disabled={!canDecide || pending}
                onClick={() => onDecidir(p.lead_id, "dismiss", p.seq)}
                aria-label={`${t("Ignorar")}: ${p.next_action}`}
              >
                <X size={14} aria-hidden />
                {t("Ignorar")}
              </Button>
              <Button
                className="max-md:flex-1"
                disabled={!canDecide || pending}
                onClick={() => onDecidir(p.lead_id, "approve", p.seq)}
                aria-label={`${t("Aprovar")}: ${p.next_action}`}
              >
                <Check size={14} aria-hidden />
                {t("Aprovar")}
              </Button>
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

function Historico({ itens }: { itens: DecisaoPassada[] }) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  if (itens.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={Checks}
          headline={t("Nenhuma decisão registrada ainda")}
          subcopy={t(
            "Aprovar e ignorar ficam registrados. Quando você decidir a primeira, ela aparece aqui.",
          )}
        />
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <ul className="divide-y divide-border" data-testid="sugestoes-decididas">
        {itens.map((d) => (
          <li key={d.activity_id} className="flex flex-col gap-1.5 p-4 sm:px-5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {/* IGNORAR NÃO É "NADA ACONTECEU": ganha o mesmo destaque visual de
                  aprovar, porque a wave 4 existe exatamente para que a recusa
                  seja uma decisão registrada e não uma ausência. */}
              <Badge
                variant={d.decision === "approve" ? "success" : "neutral"}
                className="whitespace-nowrap"
              >
                {d.decision === "approve" ? t("Aprovada") : t("Ignorada")}
              </Badge>
              <span className="text-[15px] font-semibold lg:text-sm">{d.lead_title}</span>
              <span className="text-xs text-muted-foreground">
                {t("por")} {d.decided_by ?? "—"} · {quando(d.decided_at, localeDaData)}
              </span>
            </div>
            <p className="text-sm break-words text-muted-foreground">{d.next_action}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
