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

import { CLASSE_DO_NUMERO_DA_META } from "./_form";

const ERRO: Record<string, string> = {
  validation_failed: "Informe uma quantidade de agendas maior que zero.",
  unauthenticated: "Sua sessão expirou. Entre de novo.",
  forbidden_tenant: "Você não está em nenhuma organização ativa.",
  forbidden_role: "Só quem administra a empresa pode definir a meta.",
  erro_ao_gravar: "Não consegui gravar a meta agora. Tente de novo em instantes.",
};

export function FormularioDaMetaDeAgendas({
  mes,
  alvoAtual,
}: {
  mes: string;
  alvoAtual: number | null;
}) {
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
      const r = await definirMetaMensal({
        periodo: mes,
        indicador: "agendas_por_dia_util",
        alvo: numero,
      });
      if (r.ok) {
        toast.success(t("Meta salva."));
        router.refresh();
        return;
      }
      setErro(t(ERRO[r.error] ?? "Não consegui salvar a meta agora."));
    });
  }

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5" data-meta-de-agendas="">
      <section className="space-y-1" aria-labelledby="meta-de-agendas">
        <h2 id="meta-de-agendas" className="ds-titulo-de-cartao">
          {t("Meta de agendas por dia")}
        </h2>
        <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
          {t(
            "Quantas agendas a equipe e a IA devem marcar por dia útil. O Painel do gestor mostra o que foi marcado contra esse número, no dia, na semana e em 30 dias.",
          )}
        </p>
      </section>
      <form onSubmit={salvar} className="flex flex-col gap-4" noValidate>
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
            className={CLASSE_DO_NUMERO_DA_META}
            placeholder="0"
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
        <div className="flex sm:justify-end">
          {/* Secundário: a meta de vendas, ao lado, tem o principal da tela
              (um principal por tela, DESIGN.md 6, regra 12). */}
          <Button type="submit" variant="outline" disabled={isPending} className="w-full sm:w-auto">
            {isPending ? t("Salvando…") : t("Salvar meta de agendas")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
