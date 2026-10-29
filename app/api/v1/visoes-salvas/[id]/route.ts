import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * DELETE /api/v1/visoes-salvas/[id] — apaga uma visão de QUEM PEDIU (Nautilus).
 * A visão de outra pessoa devolve 404, sem dizer que existe.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function DELETE(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "saved_views" });
  if (!authz.ok) return authz.response;
  const { id } = await params;

  const { data, error } = await createAdminClient()
    .from("saved_views")
    .delete()
    .eq("organization_id", authz.org.orgId)
    .eq("user_id", authz.user.id)
    .eq("id", id)
    .select("id, tela")
    .maybeSingle();
  if (error) return fail("internal_error", "Erro ao apagar a visão.", 500, { requestId });
  if (!data) return fail("not_found", traduzir("Visão não encontrada.", authz.user.idioma), 404, { requestId });

  void audit({
    action: "saved_view.deleted",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "saved_view",
    resourceId: id,
    requestId,
    metadata: { tela: (data as { tela: string }).tela },
  });
  return ok({ id }, { requestId });
}
