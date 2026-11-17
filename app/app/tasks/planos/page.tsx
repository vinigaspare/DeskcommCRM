import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";

import { PlanosDeTarefa } from "./_client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Planos de tarefa" };

export default async function PaginaDePlanosDeTarefa() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");

  // Só para a tela não pedir a lista de responsáveis a quem a rota recusa
  // (`/team/assignable` é `agent`+). Quem pode gravar continua sendo a rota.
  const podeVerEquipe =
    (user.is_platform_admin && !user.support) || ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent;

  return <PlanosDeTarefa podeVerEquipe={podeVerEquipe} />;
}
