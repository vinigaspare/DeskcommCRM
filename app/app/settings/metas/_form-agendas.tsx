"use client";

/**
 * A meta de agendas por dia útil (Nautilus 6.8).
 *
 * Um número só. Não pede mês: a meta diária vale de agora em diante, até ser
 * trocada. A action grava no mês corrente, e o Painel do gestor lê a mais
 * recente que não seja do futuro.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { definirMetaMensal } from "@/app/actions/settings/definirMetaMensal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";

const ERRO: Record<string, string> = {
  validation_failed: "Informe uma quantidade de agendas maior que zero.",
  unauthenticated: "Sua sessão expirou. Entre de novo.",
  forbidden_tenant: "Você não está em nenhuma organização ativa.",
  forbidden_role: "Só quem administra a empresa pode definir a meta.",
  erro_ao_gravar: "Não consegui gravar a meta agora. Tente de novo em instantes.",
};

export function FormularioDaMetaDeAgendas({ mes, alvoAtual }: { mes: string; alvoAtual: number | null }) {
  const t = useT();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [alvo, setAlvo] = useState(alvoAtual === null ? "" : String(alvoAtual));
  const [erro, setErro] = useState<string | null>(null);

  function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const numero = Number.parseInt(alvo, 10);
    if (!Number.isInteger(numero) || numero < 1) {
      setErro(t("Informe uma quantidade de agendas maior que zero."));
      return;
    }
    setErro(null);
    startTransition(async () => {
      const r = await definirMetaMensal({ periodo: mes, indicador: "agendas_por_dia_util", alvo: numero });
      if (r.ok) {
        toast.success(t("Meta salva."));
        router.refresh();
        return;
      }
      setErro(t(ERRO[r.error] ?? "Não consegui salvar a meta agora."));
    });
  }

  return (
    <Card className="max-w-xl p-6" data-meta-de-agendas="">
      <form onSubmit={salvar} className="flex flex-col gap-5" noValidate>
        <div className="flex flex-col gap-2">
          <Label htmlFor="alvo-agendas">{t("Agendas marcadas por dia útil")}</Label>
          <Input
            id="alvo-agendas"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={alvo}
            aria-invalid={erro ? true : undefined}
            aria-describedby="alvo-agendas-ajuda"
            onChange={(e) => {
              setAlvo(e.target.value);
              setErro(null);
            }}
          />
          {erro ? (
            <p id="alvo-agendas-ajuda" role="alert" className="text-xs text-error-fg">
              {erro}
            </p>
          ) : (
            <p id="alvo-agendas-ajuda" className="text-xs text-muted-foreground">
              {alvoAtual === null
                ? t("Ainda não há meta de agendas. Ela vale de segunda a sexta, até você trocar.")
                : t("Vale de segunda a sexta, até você trocar. Salvar de novo corrige o número.")}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={isPending}>
            {isPending ? t("Salvando…") : t("Salvar meta de agendas")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
