"use client";

/**
 * A fileira de links entre Casos e Alertas (base E, Etapa 6).
 *
 * Alertas mora dentro da aba Casos e não tem aba própria na casca: é por aqui
 * que se passa de uma tela à outra. Cada rota continua existindo; a fileira só
 * marca a atual com `aria-current="page"`.
 *
 * Quem vê cada link é quem já podia abrir a página: Casos exige o papel de
 * quem atende (a página redireciona abaixo disso) e Alertas abre para qualquer
 * pessoa da empresa. Com um link só não há o que alternar, e a fileira some.
 *
 * As contagens saem das mesmas consultas que o menu e o sino já fazem em toda
 * tela (`useCases("open")` e `useAgentInbox("open")`): a fileira não cria
 * pedido novo, só lê o que já está na memória.
 */
import Link from "next/link";

import { ContadorSegmentado } from "@/components/ui/controle-segmentado";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { useAgentInbox } from "@/hooks/ai/useAgentInbox";
import { useCases } from "@/hooks/ai/useCases";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

export type TelaDeCasos = "casos" | "alertas";

function AbertosDeCasos() {
  const t = useT();
  const { data } = useCases("open");
  if (!data || data.open_count === 0) return null;
  return <ContadorSegmentado rotulo={t("Casos abertos")}>{data.open_count}</ContadorSegmentado>;
}

function AbertosDeAlertas() {
  const t = useT();
  const { data, podeConsultar } = useAgentInbox("open");
  if (!podeConsultar || !data || data.open_count === 0) return null;
  return <ContadorSegmentado rotulo={t("Alertas abertos")}>{data.open_count}</ContadorSegmentado>;
}

export function FileiraDeCasos({
  atual,
  podeVerCasos,
}: {
  atual: TelaDeCasos;
  /** O mesmo papel que a página de Casos cobra. Sem ele o link não aparece. */
  podeVerCasos: boolean;
}) {
  const t = useT();
  if (!podeVerCasos) return null;
  return (
    <nav
      aria-label={t("Casos e alertas")}
      data-testid="fileira-de-casos"
      className={cn(trilhoSegmentado, "shrink-0 self-start max-md:flex max-md:w-full")}
    >
      <Link
        href="/app/ai/cases"
        aria-current={atual === "casos" ? "page" : undefined}
        className={cn(opcaoSegmentada(atual === "casos"), "max-md:flex-1 max-md:justify-center")}
      >
        {t("Casos")}
        <AbertosDeCasos />
      </Link>
      <Link
        href="/app/ai/inbox"
        aria-current={atual === "alertas" ? "page" : undefined}
        className={cn(opcaoSegmentada(atual === "alertas"), "max-md:flex-1 max-md:justify-center")}
      >
        {t("Alertas")}
        <AbertosDeAlertas />
      </Link>
    </nav>
  );
}
