"use client";

import { useRouter } from "next/navigation";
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
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { apiClient } from "@/lib/api/client";
import { diaNoFuso } from "@/lib/datas/dia-no-fuso";
import { ApiError } from "@/lib/api/types";

interface Props {
  readonly agenciaNome: string;
  readonly desde: string;
  /** Quem está aqui pela agência vê o aviso, mas não remove a si mesmo. */
  readonly podeRemover: boolean;
  /** Fuso da empresa: a data sai igual no servidor e no navegador. */
  readonly fuso: string;
}

/** Nautilus 6.10: a agência que cuida da empresa, e o dono tirando a agência. */
export function AgenciaDaEmpresa({ agenciaNome, desde, podeRemover, fuso }: Props) {
  const t = useT();
  const tag = useTagDeIdioma();
  const router = useRouter();
  const [removendo, setRemovendo] = useState(false);

  async function remover() {
    setRemovendo(true);
    try {
      await apiClient.post("/api/v1/agencia/remover", {});
      toast.success(t("A agência foi removida desta empresa."));
      router.refresh();
    } catch (erro) {
      toast.error(erro instanceof ApiError ? erro.message : t("Não foi possível remover a agência."));
    } finally {
      setRemovendo(false);
    }
  }

  return (
    <Card className="flex flex-col gap-3 p-4 sm:p-5" data-agencia-da-empresa>
      <div>
        <h2 className="text-base font-semibold">{t("Agência")}</h2>
        <p className="mt-1 text-sm">
          {t("Esta empresa foi criada pela agência")} <strong className="font-medium">{agenciaNome}</strong>{" "}
          {t("em")} {diaNoFuso(desde, tag, fuso)}.
        </p>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          {t(
            "Quem é da agência entra como administrador e não ocupa vaga do plano. Ao remover, essas pessoas perdem o acesso e a agência não entra mais.",
          )}
        </p>
      </div>
      {podeRemover ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" className="self-start" disabled={removendo}>
              {removendo ? t("Removendo…") : t("Remover a agência")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("Remover a agência?")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t(
                  "As pessoas da agência perdem o acesso a esta empresa agora, e os tokens de integração e os convites pendentes que elas criaram deixam de valer. Para ter a agência de volta, ela precisa ser convidada pela Equipe.",
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
              <AlertDialogAction onClick={remover}>{t("Remover a agência")}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : (
        <p className="text-sm text-muted-foreground">{t("Você está aqui pela agência. Só o dono da empresa pode removê-la.")}</p>
      )}
    </Card>
  );
}
