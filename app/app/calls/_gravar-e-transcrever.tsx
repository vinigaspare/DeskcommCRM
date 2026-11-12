"use client";
/**
 * O interruptor que grava e transcreve as ligações da equipe ("Eu ligo" e
 * "Ligar pelo WhatsApp"). Nasce desligado: grava voz, que é dado sensível, e a
 * transcrição gasta a chave de IA da empresa. A frase diz as duas coisas, e
 * lembra de avisar o cliente.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

const ID_DO_BOTAO = "gravar-e-transcrever";
const CHAVE = ["transcricao-de-ligacoes"];

export function GravarETranscrever() {
  const t = useT();
  const qc = useQueryClient();
  const estado = useQuery({
    queryKey: CHAVE,
    queryFn: async () => (await apiClient.get<{ data: { ligada: boolean } }>("/api/v1/settings/transcricao-de-ligacoes")).data,
  });
  const mudar = useMutation({
    mutationFn: (ligada: boolean) => apiClient.patch("/api/v1/settings/transcricao-de-ligacoes", { ligada }),
    onSuccess: (_r, ligada) => {
      toast.success(ligada ? t("As ligações da equipe passam a ser gravadas e transcritas.") : t("Gravação e transcrição desligadas."));
      void qc.invalidateQueries({ queryKey: CHAVE });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : t("Não consegui salvar.")),
  });

  const ligada = mudar.isPending ? Boolean(mudar.variables) : (estado.data?.ligada ?? false);
  // O rótulo aponta para o botão por `htmlFor`, sem envolvê-lo: um <label> em volta
  // do Switch repassa o clique ao botão, que liga e desliga no mesmo toque.
  return (
    <div className="flex items-start gap-3" data-testid="gravar-e-transcrever">
      <Switch id={ID_DO_BOTAO} checked={ligada} onCheckedChange={(v) => mudar.mutate(v)} disabled={estado.isLoading || mudar.isPending} />
      <span className="flex flex-col gap-0.5">
        <label htmlFor={ID_DO_BOTAO} className="cursor-pointer text-sm font-medium">
          {t("Gravar e transcrever as ligações da equipe")}
        </label>
        <span className="max-w-2xl text-xs text-muted-foreground">
          {t("Vale para o Eu ligo e para o Ligar pelo WhatsApp. O áudio e o texto ficam na ligação, aqui em Chamadas. A transcrição usa a chave de IA da empresa. Avise o cliente, no começo da ligação, que ela é gravada.")}
        </span>
      </span>
    </div>
  );
}
