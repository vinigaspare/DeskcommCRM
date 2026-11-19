"use client";

import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/hooks/i18n/useT";
import { useDeleteFollowupFlow } from "@/hooks/followup/useFollowupFlow";
import { useDuplicateFollowupFlow, useExportFollowupFlow } from "@/hooks/followup/useFollowupFlows";
import { Copy, DotsThree, DownloadSimple, Trash } from "@/lib/ui/icons";

/**
 * O "…" da linha de um fluxo (revisão visual, lote 5): Duplicar, Exportar e
 * Excluir saem da linha e vêm para cá, como no menu da linha de Agentes. Quatro
 * botões por fluxo, com um "Excluir" vermelho sempre à vista, pesavam a lista
 * inteira. Renomear segue visível ao lado.
 *
 * Excluir continua pedindo confirmação, com o mesmo texto do botão que existia
 * (`DeleteFollowupFlowButton`, que o editor do fluxo ainda usa).
 */
export function FlowRowMenu({ flowId, flowName }: { flowId: string; flowName: string }) {
  const t = useT();
  const [confirmar, setConfirmar] = useState(false);
  const duplicate = useDuplicateFollowupFlow();
  const exportar = useExportFollowupFlow();
  const del = useDeleteFollowupFlow();
  const ocupado = duplicate.isPending || exportar.isPending || del.isPending;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Menu de ações")}
            disabled={ocupado}
            data-testid="menu-do-fluxo"
            className="md:size-8"
          >
            <DotsThree size={18} aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            data-testid="duplicate-followup-flow"
            onSelect={() => duplicate.mutate(flowId)}
          >
            <Copy size={14} aria-hidden className="mr-2" /> {t("Duplicar")}
          </DropdownMenuItem>
          {/* Baixa o fluxo como `.fluxo.json`, o arquivo que «Importar fluxo» aceita. */}
          <DropdownMenuItem
            data-testid="export-followup-flow"
            onSelect={() => exportar.mutate(flowId)}
          >
            <DownloadSimple size={14} aria-hidden className="mr-2" /> {t("Exportar")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            data-testid="delete-followup-flow"
            onSelect={(e) => {
              e.preventDefault();
              setConfirmar(true);
            }}
            className="text-destructive focus:text-destructive"
          >
            <Trash size={14} aria-hidden className="mr-2" /> {t("Excluir")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Excluir “{nome}”?").replace("{nome}", flowName)}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("Inscrições e versões deste fluxo são apagadas junto. Não é possível desfazer.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={del.isPending}
              onClick={(e) => {
                e.preventDefault();
                del.mutate(flowId, { onSuccess: () => setConfirmar(false) });
              }}
            >
              {del.isPending ? t("Excluindo…") : t("Excluir")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
