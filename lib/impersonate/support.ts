import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fail } from "@/lib/api/wrappers";

export const supportSchema = z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), actor_user_id: z.string().uuid(),
  auth_session_id: z.string().uuid(), previous_organization_id: z.string().uuid().nullable(),
  expires_at: z.string(), name: z.string(), locale: z.string().nullable(),
  access_mode: z.enum(["full", "support_readonly"]), status: z.enum(["active", "expired", "revoked"]),
});
export type SupportContext = z.infer<typeof supportSchema>;

/** Chamar depois de getUser. A RPC resolve auth.uid + auth.session_id, nunca cookie. */
export async function readSupportContext(db: Awaited<ReturnType<typeof createClient>>): Promise<SupportContext | null> {
  const { data, error } = await db.rpc("fn_support_context");
  if (error) throw new Error("Não foi possível confirmar o acompanhamento administrativo.");
  return data === null ? null : supportSchema.parse(data);
}

export function supportWriteError(support: SupportContext | null | undefined, organizationId?: string): string | null {
  if (!support || (organizationId && organizationId !== support.organization_id)) return null;
  if (support.status !== "active") return "O acompanhamento terminou. Saia do acompanhamento para continuar.";
  if (support.access_mode !== "full") return "Este acompanhamento permite somente leitura.";
  return null;
}

/** Guarda de EFEITO, antes dos clientes service role. Não substitui RBAC/MFA.
 * Sem cookie de usuário, workers/tokens seguem sua autorização própria.
 * targetOrganizationId é exclusivamente path ou registro confiável de administração.
 */
export async function requireSupportWrite(targetOrganizationId?: string) {
  try {
    const { loadAuthUser } = await import("@/lib/auth/server");
    const user = await loadAuthUser();
    if (!user) return null;
    const support = user.support;
    const message = supportWriteError(support, targetOrganizationId);
    return message ? fail("forbidden", message, 403) : null;
  } catch {
    return fail("upstream_unavailable", "Não foi possível confirmar a permissão de acompanhamento.", 503);
  }
}

/**
 * A guarda do retorno de OAuth, antes de queimar o nonce e de qualquer escrita.
 *
 * Identidade vem do state HMAC já verificado, nunca do body. O state foi emitido
 * quando quem iniciou tinha o papel; o retorno chega depois, sem cookie, e é
 * aqui que se confere de novo no banco (`fn_callback_write_allowed`): a guarda
 * do acompanhamento de suporte, como antes, E vínculo ativo com pelo menos
 * `papelMinimo` (o mesmo da rota que iniciou), ou acompanhamento pleno e válido.
 * Quem saiu da equipe ou perdeu o papel entre a ida e a volta é recusado.
 * `adminDaPlataforma` aceita também o administrador da plataforma com escopo
 * pleno e vínculo ativo, quando o início também aceitava (Nuvemshop).
 */
export async function supportCallbackWriteAllowed(
  organizationId: string,
  actorId: string | undefined,
  sessionId: string | undefined,
  papelMinimo: "viewer" | "agent" | "manager" | "admin",
  opcoes: { adminDaPlataforma?: boolean } = {},
): Promise<boolean> {
  if (!actorId) return false;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data, error } = await createAdminClient().rpc("fn_callback_write_allowed", {
    p_org: organizationId,
    p_actor: actorId,
    p_session: sessionId ?? null,
    p_papel_minimo: papelMinimo,
    p_admin_da_plataforma: opcoes.adminDaPlataforma ?? false,
  });
  return !error && data === true;
}
export async function authenticatedSessionId(): Promise<string> {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) throw new Error("Sessão ausente.");
  const { data } = await db.auth.getClaims();
  return z.string().uuid().parse(data?.claims.session_id);
}
