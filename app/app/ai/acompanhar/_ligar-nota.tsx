"use client";

/**
 * O botão que liga a nota das conversas do agente (Nautilus 6.6, Fase 4). A nota
 * gasta a chave de IA da empresa, por isso nasce desligada e a frase diz isso.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

const ID_DO_BOTAO = "nota-das-conversas";

export function LigarNotaDaConversa({ ligada }: { ligada: boolean }) {
  const t = useT();
  const router = useRouter();
  const [valor, setValor] = useState(ligada);
  const [salvando, setSalvando] = useState(false);

  async function mudar(novo: boolean) {
    setSalvando(true);
    setValor(novo);
    try {
      await apiClient.patch("/api/v1/settings/nota-da-conversa", { ligada: novo });
      toast.success(novo ? t("A IA vai dar nota às conversas.") : t("Nota das conversas desligada."));
      router.refresh();
    } catch (err) {
      setValor(!novo);
      toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
    } finally {
      setSalvando(false);
    }
  }

  // O rótulo aponta para o botão por `htmlFor`, sem envolvê-lo: um <label> em volta
  // do Switch repassa o clique ao botão, que liga e desliga no mesmo toque.
  return (
    <div className="flex items-start gap-3">
      <Switch id={ID_DO_BOTAO} checked={valor} onCheckedChange={mudar} disabled={salvando} />
      <span className="flex flex-col gap-0.5">
        <label htmlFor={ID_DO_BOTAO} className="cursor-pointer text-sm font-medium">
          {t("Dar nota às conversas do agente")}
        </label>
        <span className="text-xs text-muted-foreground">
          {t("Depois que a conversa para por 2 horas, a IA dá uma nota de 0 a 10 ao atendimento, com um ponto forte e um ponto a melhorar. Usa a chave de IA da empresa.")}
        </span>
      </span>
    </div>
  );
}
