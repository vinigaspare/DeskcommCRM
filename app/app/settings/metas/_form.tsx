"use client";

/**
 * O cadastro da meta mensal (issue #3025, fatia 1).
 *
 * Um mês e um número. O formulário não escolhe o indicador nem o funil: nesta
 * fatia o indicador é um só (vendas ganhas) e o escopo é a empresa — oferecer um
 * seletor com uma opção seria prometer o que a fatia seguinte traz.
 *
 * Cada recusa vira uma frase que diz O QUE FAZER, como as vizinhas de
 * Configurações: "forbidden_role" mandaria um atendente tentar de novo para
 * falhar igual, então ela diz quem pode.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { definirMetaMensal } from "@/app/actions/settings/definirMetaMensal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SeletorDeMes } from "@/components/settings/SeletorDeMes";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";

/**
 * O número da meta em tamanho de dado (base E): é o que a pessoa veio digitar.
 * Exportado para a meta de agendas usar o mesmo desenho.
 */
// Revisão de 19/11/2026: 80px com um número de 36px lia como caixa de texto,
// sobretudo vazia. Número médio (24px) num campo de 56px, ainda maior que os
// campos comuns e acima dos 44px de toque.
export const CLASSE_DO_NUMERO_DA_META = "ds-numero-medio h-14 lg:h-14";

const ERRO_EM_PORTUGUES: Record<string, string> = {
  validation_failed: "Confira os campos: o mês e a quantidade precisam estar preenchidos.",
  unauthenticated: "Sua sessão expirou. Entre de novo.",
  forbidden_tenant: "Você não está em nenhuma organização ativa.",
  forbidden_role: "Só quem administra a empresa pode definir a meta.",
  erro_ao_gravar: "Não consegui gravar a meta agora. Tente de novo em instantes.",
};

export function FormularioDaMeta({ mes, alvoAtual }: { mes: string; alvoAtual: number | null }) {
  const t = useT();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [periodo, setPeriodo] = useState(mes);
  const [alvo, setAlvo] = useState(alvoAtual === null ? "" : String(alvoAtual));

  const numero = Number.parseInt(alvo, 10);
  const podeSalvar = /^\d{4}-\d{2}$/.test(periodo) && Number.isInteger(numero) && numero > 0;

  function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    if (!podeSalvar) {
      toast.error(t("Informe um mês e uma quantidade de vendas maior que zero."));
      return;
    }
    startTransition(async () => {
      const resultado = await definirMetaMensal({ periodo, alvo: numero });
      if (resultado.ok) {
        toast.success(t("Meta salva."));
        router.refresh();
        return;
      }
      toast.error(t(ERRO_EM_PORTUGUES[resultado.error] ?? "Não consegui salvar a meta agora."));
    });
  }

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="space-y-1">
        <h2 className="ds-titulo-de-cartao">{t("Meta de vendas")}</h2>
        <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
          {t(
            "Quanto a empresa quer vender no mês. O Desempenho mostra o realizado, o percentual e o quanto falta.",
          )}
        </p>
      </div>
      <form onSubmit={salvar} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="periodo">{t("Mês")}</Label>
          {/* Pílula no idioma da tela, no lugar do campo de mês do navegador
              (que aparecia em inglês). O valor continua "AAAA-MM". */}
          <SeletorDeMes
            id="periodo"
            value={periodo}
            onChange={setPeriodo}
            className="self-start sm:w-64"
          />
          <p className="text-xs text-muted-foreground">
            {t("A meta vale para o mês escolhido, do dia 1º ao último.")}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="alvo">{t("Vendas ganhas no mês")}</Label>
          <Input
            id="alvo"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={alvo}
            onChange={(e) => setAlvo(e.target.value)}
            className={CLASSE_DO_NUMERO_DA_META}
          />
          <p className="text-xs text-muted-foreground">
            {alvoAtual === null
              ? t("Ainda não há meta para este mês.")
              : t("Salvar de novo corrige a meta deste mês, sem duplicar.")}
          </p>
        </div>

        <div className="flex sm:justify-end">
          <Button type="submit" disabled={isPending || !podeSalvar} className="w-full sm:w-auto">
            {isPending ? t("Salvando…") : t("Salvar meta")}
          </Button>
        </div>
      </form>
      <p className="border-t border-border pt-3 text-xs text-muted-foreground">
        {t(
          "Nesta primeira versão a meta é da empresa inteira, para a quantidade de vendas ganhas: o que conta é o negócio fechado como ganho dentro do mês. Meta por vendedor, por período maior e por funil ficam para as próximas fatias.",
        )}
      </p>
    </Card>
  );
}
