"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { refreshCredentialsView } from "../_actions";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ArrowsClockwise, Check, PencilSimple, Trash } from "@/lib/ui/icons";
import { apiClient } from "@/lib/api/client";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import {
  credentialStatus,
  credentialsListQueryKey,
  type CredentialRow,
  type CredentialStatus,
} from "@/hooks/ai/useCredentials";
import { useT } from "@/hooks/i18n/useT";
import { ehProvedorDeDecisao, PROVEDORES_COM_CHAVE } from "@/lib/ai/pontos/provedores";
import { descreverErroDeValidacao } from "@/lib/ai/credenciais/erro-de-validacao";
import { RotateCredentialDialog } from "./RotateCredentialDialog";

interface Props {
  credential: CredentialRow;
  canWrite: boolean;
  usageCount: number;
  /**
   * As tarefas em que a chave trabalha fora dos agentes (hoje, as do Jev). Não
   * trava a exclusão como `usageCount`: excluir desliga o Jev, e o diálogo avisa.
   */
  usadaEm?: readonly string[];
  /** As frases do diálogo de exclusão para a chave do Jev em uso (`avisoAoExcluirAChaveDoJev`). */
  avisoAoExcluir?: readonly string[];
}

const STATUS_LABEL: Record<CredentialStatus, string> = {
  validated: "Validada",
  validating: "Validando…",
  unvalidated: "Não validada",
  invalid: "Inválida",
  inactive: "Inativa",
};

// O selo de estado nas cores da fundação: verde só para o que foi conferido.
const STATUS_VARIANT: Record<CredentialStatus, "success" | "info" | "neutral" | "error"> = {
  validated: "success",
  validating: "info",
  unvalidated: "neutral",
  invalid: "error",
  inactive: "neutral",
};

export function CredentialCard({ credential, canWrite, usageCount, usadaEm = [], avisoAoExcluir }: Props) {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const status = credentialStatus(credential);
  const last4 = credential.api_key_last4 ?? "????";
  const inUse = usageCount > 0;
  const erro = descreverErroDeValidacao(credential.validation_error, credential.provider);
  const provedor = PROVEDORES_COM_CHAVE.find((p) => p.id === credential.provider);

  const onRevalidate = () => {
    startTransition(async () => {
      try {
        await apiClient.post(`/api/v1/ai/credentials/${credential.id}/revalidate`, {});
        toast.success(t("Revalidando…"));
        await qc.invalidateQueries({ queryKey: credentialsListQueryKey });
      } catch (err) {
        showApiError(err);
      }
    });
  };

  const onDelete = () => {
    startTransition(async () => {
      try {
        const res = await apiClient.delete<{ data?: { jev_desligado?: boolean } }>(
          `/api/v1/ai/credentials/${credential.id}`,
        );
        toast.success(
          res?.data?.jev_desligado
            ? t("Credencial removida. O Jev foi desligado.")
            : t("Credencial removida."),
        );
        setDeleteOpen(false);
        await qc.invalidateQueries({ queryKey: credentialsListQueryKey });
        await refreshCredentialsView();
        router.refresh();
      } catch (err) {
        showApiError(err);
      }
    });
  };

  const deleteButton = (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t("Excluir credencial")}
      disabled={!canWrite || inUse || isPending}
      onClick={() => setDeleteOpen(true)}
    >
      <Trash aria-hidden />
    </Button>
  );

  return (
    <Card className="flex h-full flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="ds-titulo-de-cartao truncate" title={credential.label}>
            {credential.label}
          </h3>
          {/* Só o fim da chave, como sempre: o valor nunca volta do servidor. */}
          <p className="mt-0.5 truncate text-sm text-muted-foreground">
            <span className="font-mono">…{last4}</span>
            {/* O provedor em elemento próprio: a tela já não agrupa por
                provedor, então é aqui que ele é dito quando o nome não o diz. */}
            {provedor && provedor.rotulo !== credential.label && (
              <>
                <span aria-hidden> · </span>
                <span>{provedor.rotulo}</span>
              </>
            )}
          </p>
        </div>
        <Badge variant={STATUS_VARIANT[status]} className="shrink-0 whitespace-nowrap">
          {status === "validated" && <Check aria-hidden className="size-3.5" />}
          {t(STATUS_LABEL[status])}
        </Badge>
      </div>

      {credential.validation_error && (
        <p className="text-[13px] text-destructive" title={credential.validation_error}>
          {erro.generico
            ? `${t("Falha na validação")} (${credential.validation_error}).`
            : t(erro.frase)}
          {erro.chaveErrada && provedor && (
            <>
              {" "}
              <a
                className="underline underline-offset-4"
                href={provedor.ondePegarAChave}
                target="_blank"
                rel="noreferrer"
              >
                {t("Onde pegar a chave")}
              </a>
            </>
          )}
        </p>
      )}

      {status === "unvalidated" && (
        <p className="text-[13px] text-muted-foreground">
          {t("A validação não terminou. Clique em revalidar para testar a chave agora.")}
        </p>
      )}

      {/* "Em uso por" conta versões de agente, e nenhuma aponta para a chave do
          Jev: o "0" dela, colado no "Usada em" logo abaixo, dizia que dava para
          excluí-la sem efeito. */}
      {!ehProvedorDeDecisao(credential.provider) && (
        <dl className="grid grid-cols-2 border-t border-border pt-4">
          <div className="pr-4">
            <dt className="text-[13px] text-muted-foreground">{t("Modelos disponíveis")}</dt>
            <dd className="ds-numero-medio mt-1">{credential.models_available?.length ?? "—"}</dd>
          </div>
          <div className="border-l border-border pl-4">
            <dt className="text-[13px] text-muted-foreground">{t("Em uso por")}</dt>
            <dd className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
              <span className="ds-numero-medio">{usageCount}</span>
              <span className="text-[13px] text-muted-foreground">
                {usageCount === 1 ? t("versão de agente") : t("versões de agente")}
              </span>
            </dd>
          </div>
        </dl>
      )}

      {usadaEm.length > 0 && (
        <p className="text-[13px]" data-testid="credencial-usada-em">
          <span className="text-muted-foreground">{t("Usada em")}:</span>{" "}
          {usadaEm.map((tarefa) => t(tarefa)).join(", ")}
        </p>
      )}

      {canWrite && (
        <div className="mt-auto flex items-center justify-around border-t border-border pt-2">
          {/* Rotacionar é o caminho que NÃO passa pela exclusão — e por isso
              fica habilitado mesmo com a chave em uso. É por aqui que o
              operador de um agente publicado troca a chave. */}
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("Editar credencial")}
            disabled={isPending}
            onClick={() => setEditOpen(true)}
          >
            <PencilSimple aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("Revalidar credencial")}
            disabled={isPending}
            onClick={onRevalidate}
          >
            <ArrowsClockwise aria-hidden />
          </Button>
          {inUse ? (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>{deleteButton}</span>
                </TooltipTrigger>
                {/* Sem largura máxima o Radix desenha `minWidth: max-content`: esta
                    frase, de 267 caracteres, vira UMA linha de ~1467px e o fim dela sai
                    da tela em 1280, 1366 e 1440. Mesmo padrão de PlatformAdminsTable. */}
                <TooltipContent className="max-w-xs break-words">
                  {t("Em uso por")} {usageCount} {t("versão(ões) de agente")}. {t("Para trocar a chave, use editar. Para excluir, nenhuma versão pode estar usando a chave — e versão já publicada ou substituída não aceita mais apontar para outra chave, então a exclusão fica travada enquanto esse histórico existir.")}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : (
            deleteButton
          )}
        </div>
      )}

      <RotateCredentialDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        credential={credential}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Remover credencial")} &ldquo;{credential.label}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {/* O diálogo só abre com `usageCount === 0` (a chave em uso tem o
                  botão desabilitado), então não há agente a avisar — a frase
                  antiga ("agents vão falhar") descrevia um caso que não chega
                  aqui. O que sobra é o irreversível — e, na chave do Jev, que
                  não trava, o efeito de excluí-la (a rota o desliga). */}
              {avisoAoExcluir && <>{avisoAoExcluir.map((frase) => t(frase)).join(" ")} </>}
              {t("Esta ação não pode ser desfeita.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete} disabled={isPending}>
              {t("Remover")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
