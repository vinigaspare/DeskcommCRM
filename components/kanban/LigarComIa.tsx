"use client";
/**
 * NAUTILUS (6.6): "IA liga", na ficha do negócio.
 *
 * Some quando a empresa não tem agente de voz ou tronco: um botão que sempre
 * recusa ensinaria a não clicar. Com os dois, abre a escolha do motivo e põe a
 * ligação na fila; quem liga é o agente de voz, no horário da empresa. Quando
 * a regra diz não (pediu para sair, recusou ligação, já ligou hoje), o botão
 * fica, desligado, com a frase do motivo embaixo.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone } from "@/lib/ui/icons";
import { useState } from "react";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import {
  MOTIVOS_DA_LIGACAO,
  ROTULO_DO_MOTIVO,
  ROTULO_DO_RESULTADO,
  type MotivoDaLigacao,
  type ResultadoDaLigacao,
} from "@/lib/voice/ligacao-ia/missao";

interface EstadoDaLigacaoIa {
  disponivel: boolean;
  pode: boolean;
  mensagem: string | null;
  /** Sem horário marcado não há o que confirmar: a opção fica desligada. */
  tem_horario_marcado: boolean;
  na_fila: { id: string; status: string; motivo: MotivoDaLigacao; agendada_para: string } | null;
  ultima: { resultado: ResultadoDaLigacao | null; motivo: MotivoDaLigacao; terminou_em: string | null } | null;
}

const EXPLICACAO: Record<MotivoDaLigacao, string> = {
  confirmar_agenda: "A IA lembra o horário marcado e pergunta se a pessoa vem.",
  retomar: "A IA pergunta se ainda há interesse e oferece o retorno de alguém da equipe.",
  qualificar: "A IA faz até três perguntas sobre necessidade, prazo e decisão.",
  validar_numero: "A IA só confirma se o número é mesmo da pessoa e desliga.",
  cobrar: "A IA lembra o pagamento em aberto e oferece só o que o recado da equipe permite.",
  pesquisa_nps: "A IA pergunta a nota de 0 a 10 e o motivo.",
};

export function LigarComIa({ leadId }: { leadId: string }) {
  const t = useT();
  const idioma = useTagDeIdioma();
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  // `null` = ainda não escolhido: o padrão depende de haver horário marcado.
  const [escolhido, setEscolhido] = useState<MotivoDaLigacao | null>(null);
  const [observacao, setObservacao] = useState("");
  const chave = ["ligacao-ia", leadId];

  const estado = useQuery({
    queryKey: chave,
    queryFn: async () => (await apiClient.get<{ data: EstadoDaLigacaoIa }>(`/api/v1/leads/${leadId}/ligacao-ia`)).data,
  });

  const temHorario = estado.data?.tem_horario_marcado ?? false;
  const motivo: MotivoDaLigacao = escolhido ?? (temHorario ? "confirmar_agenda" : "qualificar");

  const pedir = useMutation({
    mutationFn: () =>
      apiClient.post(`/api/v1/leads/${leadId}/ligacao-ia`, {
        motivo,
        ...(observacao.trim() ? { observacao: observacao.trim() } : {}),
      }),
    onError: showApiError,
    onSuccess: () => {
      setAberto(false);
      setObservacao("");
      setEscolhido(null);
      void qc.invalidateQueries({ queryKey: chave });
      void qc.invalidateQueries({ queryKey: ["calls"] });
    },
  });

  const e = estado.data;
  if (!e?.disponivel) return null;

  const quando = (iso: string) => new Date(iso).toLocaleString(idioma, { dateStyle: "short", timeStyle: "short" });
  let situacao: string | null = null;
  if (e.na_fila) {
    situacao =
      e.na_fila.status === "starting"
        ? `${t("Na fila para")} ${quando(e.na_fila.agendada_para)}`
        : t("A IA está ligando agora.");
  } else if (!e.pode && e.mensagem) {
    situacao = e.mensagem;
  } else if (e.ultima?.resultado) {
    situacao = `${t("Última ligação")}: ${t(ROTULO_DO_RESULTADO[e.ultima.resultado])}`;
  }

  return (
    <div className="flex min-w-0 flex-col items-end gap-0.5" data-testid="ligar-com-ia">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!e.pode || e.na_fila !== null}
        onClick={() => setAberto(true)}
      >
        <Phone aria-hidden className="size-3.5" />
        {t("IA liga")}
      </Button>
      {situacao && <span className="max-w-[16rem] text-right text-[11px] text-text-muted">{situacao}</span>}

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("A IA liga para este contato")}</DialogTitle>
            <DialogDescription>
              {t("A ligação entra na fila e sai no horário de ligação da empresa. A conversa fica transcrita e resumida aqui na ficha.")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <RadioGroup value={motivo} onValueChange={(v) => setEscolhido(v as MotivoDaLigacao)} aria-label={t("Motivo da ligação")}>
              {MOTIVOS_DA_LIGACAO.map((m) => {
                const semHorario = m === "confirmar_agenda" && !temHorario;
                return (
                  <RadioGroupItem
                    key={m}
                    value={m}
                    disabled={semHorario}
                    label={t(ROTULO_DO_MOTIVO[m])}
                    description={semHorario ? t("Este contato não tem horário marcado para confirmar.") : t(EXPLICACAO[m])}
                  />
                );
              })}
            </RadioGroup>
            <div className="grid gap-1.5">
              <Label htmlFor="ligacao-ia-recado">{t("Recado para a IA (opcional)")}</Label>
              <Textarea
                id="ligacao-ia-recado"
                rows={2}
                maxLength={500}
                value={observacao}
                onChange={(ev) => setObservacao(ev.target.value)}
                placeholder={t("Ex.: ela pediu para ligarem depois do almoço")}
              />
            </div>
            {pedir.isError && (
              <p role="alert" className="text-sm text-destructive">
                {pedir.error instanceof Error ? pedir.error.message : t("Não foi possível pôr a ligação na fila.")}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setAberto(false)}>
              {t("Cancelar")}
            </Button>
            <Button type="button" onClick={() => pedir.mutate()} disabled={pedir.isPending}>
              {pedir.isPending ? t("Pondo na fila…") : t("Pôr na fila")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
