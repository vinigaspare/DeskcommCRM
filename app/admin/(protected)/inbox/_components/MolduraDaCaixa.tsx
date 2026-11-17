"use client";

import type { ReactNode } from "react";
import { useParams } from "next/navigation";

import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

/**
 * A moldura da caixa do painel, no jeito da caixa do CRM: a lista e a conversa
 * em cartões, lado a lado no computador.
 *
 * No celular cabe um cartão por vez: sem conversa aberta aparece a lista, com
 * conversa aberta aparece a conversa (que traz a volta para a lista). Quem diz
 * qual dos dois é a URL, a mesma que a lista já lia para marcar a selecionada.
 */
const ALTURA_NO_CELULAR = "max-lg:h-[calc(100dvh-11rem)] max-lg:min-h-[24rem]";

export function MolduraDaCaixa({ lista, children }: { lista: ReactNode; children: ReactNode }) {
  const t = useT();
  const params = useParams();
  const aberta = Boolean(params?.conversationId);

  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100dvh-6rem)] lg:min-h-[32rem]">
      <h1 className="ds-titulo-de-tela">{t("Conversas")}</h1>
      <div className="flex min-h-0 flex-1 gap-4">
        <Card
          className={cn(
            "flex w-full min-w-0 flex-col overflow-hidden lg:w-[340px] lg:shrink-0",
            aberta ? "max-lg:hidden" : ALTURA_NO_CELULAR,
          )}
        >
          {lista}
        </Card>
        <div className={cn("flex min-w-0 flex-1", aberta ? ALTURA_NO_CELULAR : "max-lg:hidden")}>
          {children}
        </div>
      </div>
    </div>
  );
}
