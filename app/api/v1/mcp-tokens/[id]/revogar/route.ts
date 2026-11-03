/**
 * POST /api/v1/mcp-tokens/:id/revogar — revoga um token de MCP.
 *
 * Nautilus 6.7. O de uso, só a dona dele; o de implantação, qualquer admin da
 * empresa. A empresa e a pessoa saem da sessão, nunca do corpo.
 */
import { requireSupportWrite } from "@/lib/impersonate/support";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "api_tokens" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", t("Token não encontrado."), 404, { requestId });

  const admin = createAdminClient();
  const { data: token } = await admin
    .from("api_tokens")
    .select("id, tipo, user_id, revoked_at")
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .in("tipo", ["uso", "implantacao"])
    .maybeSingle();
  const podeRevogar =
    !!token &&
    ((token.tipo === "uso" && token.user_id === authz.user.id) ||
      (token.tipo === "implantacao" && ROLE_RANK[authz.org.role] >= ROLE_RANK.admin));
  // Token de outra pessoa responde como inexistente: não confirma que ele existe.
  if (!token || !podeRevogar) return fail("not_found", t("Token não encontrado."), 404, { requestId });
  if (token.revoked_at) return ok({ id, revogado: true }, { requestId });

  const { error } = await admin
    .from("api_tokens")
    .update({ revoked_at: new Date().toISOString(), revoked_by: authz.user.id })
    .eq("organization_id", authz.org.orgId)
    .eq("id", id);
  if (error) return fail("internal_error", error.message, 500, { requestId });

  await audit({
    action: "token.revoked",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "api_token",
    resourceId: id,
    requestId,
    metadata: { tipo: token.tipo },
  });
  return ok({ id, revogado: true }, { requestId });
}
