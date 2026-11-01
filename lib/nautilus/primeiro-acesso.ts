/**
 * NAUTILUS: o primeiro acesso como lista de passos (repaginação, Etapa 11).
 *
 * Quatro passos que fazem o sistema começar a trabalhar: conectar o WhatsApp,
 * chamar a equipe, montar o funil e ligar a IA. Cada um é lido do que já existe
 * no banco (nada de marcar "feito" à mão), e a lista some quando os quatro estão
 * feitos. Só o administrador vê: é ele quem consegue fazer cada passo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { channelBrand } from "@/lib/channels/presentation";

export const PASSOS_DO_PRIMEIRO_ACESSO = ["whatsapp", "equipe", "funil", "ia"] as const;
export type PassoDoPrimeiroAcesso = (typeof PASSOS_DO_PRIMEIRO_ACESSO)[number];

export const ONDE_FAZER: Record<PassoDoPrimeiroAcesso, string> = {
  whatsapp: "/app/connections",
  equipe: "/app/team",
  funil: "/app/kanban",
  ia: "/app/ai/agents",
};

export interface FatosDoPrimeiroAcesso {
  canais: { provider: string | null; social_platform?: string | null; status: string | null }[];
  membros: number;
  convites: number;
  funis: number;
  agentes: { published_version_id: string | null; is_active: boolean | null; paused_at: string | null; archived_at: string | null }[];
}

export function passosFeitos(f: FatosDoPrimeiroAcesso): Record<PassoDoPrimeiroAcesso, boolean> {
  return {
    whatsapp: f.canais.some((c) => c.status === "WORKING" && channelBrand(c) === "whatsapp"),
    equipe: f.membros > 1 || f.convites > 0,
    funil: f.funis > 0,
    ia: f.agentes.some((a) => a.published_version_id && a.is_active && !a.paused_at && !a.archived_at),
  };
}

/** `null` quando a lista não deve aparecer: tudo feito, ou a leitura falhou. */
export async function carregarPrimeiroAcesso(
  supabase: SupabaseClient,
  orgId: string,
): Promise<Record<PassoDoPrimeiroAcesso, boolean> | null> {
  const [canais, membros, convites, funis, agentes] = await Promise.all([
    supabase.from("channel_sessions").select("provider, status, metadata").eq("organization_id", orgId),
    supabase.from("user_organizations").select("user_id", { count: "exact", head: true }).eq("organization_id", orgId),
    supabase.from("team_invites").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
    supabase.from("crm_pipelines").select("id", { count: "exact", head: true }).eq("organization_id", orgId).eq("is_archived", false),
    supabase.from("ai_agents").select("published_version_id, is_active, paused_at, archived_at").eq("organization_id", orgId),
  ]);
  if ([canais, membros, convites, funis, agentes].some((r) => r.error)) return null;
  const feitos = passosFeitos({
    canais: (canais.data ?? []).map((c) => ({
      provider: c.provider as string | null,
      status: c.status as string | null,
      social_platform: ((c.metadata ?? {}) as { social_platform?: string }).social_platform ?? null,
    })),
    membros: membros.count ?? 0,
    convites: convites.count ?? 0,
    funis: funis.count ?? 0,
    agentes: (agentes.data ?? []) as FatosDoPrimeiroAcesso["agentes"],
  });
  return PASSOS_DO_PRIMEIRO_ACESSO.every((p) => feitos[p]) ? null : feitos;
}
