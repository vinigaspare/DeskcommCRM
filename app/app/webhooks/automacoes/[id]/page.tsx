/**
 * Designer de automações — a mesma automação da aba Webhooks › Automações,
 * montada como caixas ligadas, no formato do construtor de follow-up.
 *
 * Fase 1: convive com o editor em lista (a gaveta do `RuleEditor`). Os dois
 * gravam o MESMO corpo pela MESMA rota (`/api/v1/automation-rules`); o desenho
 * em si não é gravado (ver `lib/automation/desenho-da-regra.ts`).
 *
 * Porta: o botão "Montar no designer" e o atalho de cada cartão na aba
 * Automações. `[id]` é tela de detalhe, alcançada pela lista, como a do
 * follow-up — por isso não entra no menu.
 */
import { notFound, redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";

import { DesignerDeAutomacao } from "./_components/DesignerDeAutomacao";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function DesignerDeAutomacaoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  // Nautilus: a automação nova pode nascer de um modelo pronto (`?modelo=`).
  const pedido = (await searchParams).modelo;
  const modelo = id === "nova" && typeof pedido === "string" ? pedido : null;
  // A mesma régua da tela Webhooks: só gerente ou administrador monta automação.
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  const canManage = !!activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;
  if (!canManage) redirect("/app/inbox");
  if (id !== "nova" && !UUID.test(id)) notFound();

  return (
    // O desenho ocupa a tela toda: a altura desconta as faixas de cima, o topo
    // (3.5rem), o cabeçalho da área e o respiro da casca, como o quadro do funil.
    <div className="flex h-[calc(100dvh-var(--faixas-de-cima,0px)-3.5rem-var(--abas-do-grupo,0px)-var(--space-6)-max(var(--space-6),var(--rodape-ocupado,0px)))] min-h-[28rem] flex-col">
      <DesignerDeAutomacao id={id} modelo={modelo} />
    </div>
  );
}
