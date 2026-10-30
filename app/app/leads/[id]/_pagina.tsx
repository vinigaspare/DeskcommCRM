"use client";
/**
 * NAUTILUS: A PÁGINA PRÓPRIA DO NEGÓCIO — o mesmo dossiê da gaveta do quadro,
 * em tela cheia, com a linha do tempo ao lado.
 *
 * Os dados vêm do MESMO quadro do funil (`useBoard` com `?lead=`, que mantém o
 * negócio mesmo com o recorte de encerrados antigos), então a página e a gaveta
 * nunca discordam sobre o negócio. Mudar de etapa fica no quadro, onde moram as
 * travas de campos obrigatórios e de motivo de perda: a página mostra a etapa e
 * leva até lá.
 */
import Link from "next/link";
import { useMemo } from "react";

import { LeadDossier } from "@/components/kanban/LeadDossier";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/hooks/i18n/useT";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useBoard } from "@/hooks/kanban/useBoard";
import { atalhosDoFunil } from "@/lib/leads/atalhos-do-card";
import { camposDoFunil, camposPorEscopo } from "@/lib/leads/campos-do-funil";
import { CaretLeft } from "@/lib/ui/icons";

export function PaginaDoNegocio({ leadId, pipelineId }: { leadId: string; pipelineId: string }) {
  const t = useT();
  const { data, isLoading, isError } = useBoard(pipelineId, leadId);
  const { data: members } = useAssignableMembers(true);
  const ownerNames = useMemo(
    () => new Map((members ?? []).map((m) => [m.user_id, m.full_name])),
    [members],
  );
  const lead = data?.leads.find((l) => l.id === leadId) ?? null;
  const linkDoQuadro = `/app/pipelines/${pipelineId}?lead=${leadId}`;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/app/pipelines/${pipelineId}`}>
            <CaretLeft size={14} aria-hidden />
            {data?.pipeline.name ?? t("Funil")}
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href={linkDoQuadro}>{t("Ver no funil")}</Link>
        </Button>
      </div>
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : isError || !data || !lead ? (
        <p className="rounded-md border border-border bg-muted p-4 text-sm text-text-muted">
          {t("Não deu para abrir este negócio. Ele pode ter sido excluído ou mudado de funil.")}
        </p>
      ) : (
        <LeadDossier
          modo="pagina"
          open
          onOpenChange={() => {}}
          lead={lead}
          pipelineId={pipelineId}
          fieldDefs={camposPorEscopo(camposDoFunil(data.pipeline.settings ?? null), "negocio")}
          stageName={data.stages.find((s) => s.id === lead.stage_id)?.name ?? "—"}
          ownerNames={ownerNames}
          atalhos={atalhosDoFunil(data.pipeline.settings ?? null)}
        />
      )}
    </div>
  );
}
