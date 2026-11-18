"use client";

import Link from "next/link";
import { ReactFlowProvider } from "@xyflow/react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/hooks/i18n/useT";
import { useAutomationRules } from "@/hooks/webhooks/useAutomationRules";

import { modeloDeAutomacao } from "@/lib/nautilus/modelos-de-automacao";
import { CanvasDaAutomacao } from "./CanvasDaAutomacao";

/**
 * O designer de automações (fase 1): abre uma automação gravada — ou uma nova,
 * com `id = "nova"` — no canvas. Lê da MESMA lista que a aba Automações usa
 * (`useAutomationRules`), então não há rota nova na API, e grava pelas mesmas
 * mutações do editor em lista.
 */
/** A barra de cima, a paleta, o canvas e o painel, nas medidas do desenho pronto. */
function EsqueletoDoDesigner() {
  return (
    <div className="flex h-full min-h-[28rem] flex-col gap-3" aria-hidden>
      <Skeleton className="h-[60px] w-full rounded-xl lg:h-[52px]" />
      <div className="flex min-h-0 flex-1 gap-3">
        <Skeleton className="hidden h-full w-60 rounded-xl lg:block" />
        <Skeleton className="h-full flex-1 rounded-xl" />
        <Skeleton className="hidden h-full w-[22rem] rounded-xl lg:block xl:w-96" />
      </div>
    </div>
  );
}

export function DesignerDeAutomacao({ id, modelo = null }: { id: string; modelo?: string | null }) {
  const t = useT();
  const nova = id === "nova";
  const { data, isLoading, isFetching, isError } = useAutomationRules();

  if (!nova && isLoading) {
    return (
      <EsqueletoDoDesigner />
    );
  }

  const regra = nova ? null : (data?.data.find((r) => r.id === id) ?? null);
  // A lista pode estar sendo recarregada (logo depois de criar, por exemplo):
  // "não existe" só depois de a resposta chegar.
  if (!nova && !regra && isFetching) {
    return (
      <EsqueletoDoDesigner />
    );
  }
  if (!nova && !regra) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-xl bg-surface p-6 text-center shadow-sm">
        <p className="max-w-md text-sm text-text-muted">
          {isError
            ? t("Não consegui carregar as automações agora. Recarregue a página; se continuar, avise quem cuida da instalação.")
            : t("Esta automação não existe mais, ou não é desta organização.")}
        </p>
        <Button asChild variant="secondary">
          <Link href="/app/webhooks?aba=automacoes">{t("Voltar para as automações")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      {/* A chave remonta o canvas quando a automação nova vira gravada (o id muda). */}
      <CanvasDaAutomacao key={regra?.id ?? `nova-${modelo ?? ""}`} regra={regra} modelo={nova ? modeloDeAutomacao(modelo) : null} />
    </ReactFlowProvider>
  );
}
