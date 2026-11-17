"use client";

import { useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { useAprovarAnonimizacaoDaEmpresa } from "@/hooks/useAdminLgpdRequest";
import { CheckCircle } from "@/lib/ui/icons";

interface Props {
  requestId: string;
  empresa: string | null;
}

/**
 * O botão com que o administrador da instalação aprova a anonimização da
 * empresa inteira. Só aparece para pedido `store_redact` em `received` (quem
 * decide é a tela que o monta).
 */
export function AprovarAnonimizacaoDaEmpresa({ requestId, empresa }: Props) {
  const t = useT();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const { mutate, isPending } = useAprovarAnonimizacaoDaEmpresa();
  const valido = motivo.trim().length >= 10;

  function confirmar() {
    if (!valido) return;
    mutate(
      { id: requestId, approved_reason: motivo.trim() },
      {
        onSuccess: () => {
          toast.success(t("Aprovação registrada. A anonimização da empresa começou."));
          setAberto(false);
          setMotivo("");
        },
        onError: () => {
          toast.error(t("Falha ao aprovar a solicitação. Tente novamente."));
        },
      },
    );
  }

  return (
    <AlertDialog open={aberto} onOpenChange={setAberto}>
      <AlertDialogTrigger asChild>
        <Button size="sm" className="gap-2">
          <CheckCircle size={16} aria-hidden />
          {t("Aprovar anonimização da empresa")}
        </Button>
      </AlertDialogTrigger>

      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Aprovar anonimização da empresa")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              "Ao confirmar, todos os contatos desta empresa são anonimizados e a empresa fica marcada como anonimizada. Não dá para desfazer.",
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {empresa && (
          <p className="rounded-lg bg-surface-elevated px-3 py-2 text-sm">
            <span className="text-muted-foreground">{t("Empresa")}: </span>
            <span className="font-medium break-words">{empresa}</span>
          </p>
        )}

        <div className="space-y-2 py-2">
          <Label htmlFor="motivo_da_aprovacao">
            {t("Justificativa")}{" "}
            <span className="text-xs text-muted-foreground">({t("mínimo 10 caracteres")})</span>
          </Label>
          <Textarea
            id="motivo_da_aprovacao"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder={t("Descreva o motivo da aprovação manual desta solicitação…")}
            rows={3}
            maxLength={500}
            className="resize-none"
          />
          <p className="text-xs text-muted-foreground">
            {motivo.trim().length}/500 {t("caracteres")}
          </p>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              confirmar();
            }}
            disabled={!valido || isPending}
          >
            {isPending ? t("Aprovando…") : t("Confirmar aprovação")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
