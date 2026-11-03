import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { atualizarFontesDoServico } from "@/lib/agenda/servicos/consulta";
import { rpcDoServico } from "@/lib/agenda/servicos/escrita";
import { ApiError } from "@/lib/api/types";
import { traduzir } from "@/lib/i18n/dicionario";

/**
 * A atualização é uma ação explícita. Viewer continua lendo sem efeitos.
 * Só pela sessão (fora de `lib/auth/public-paths.ts`): quem chama é a reserva na
 * conversa. Uma integração atualiza pelo `action: "refresh"` de `../route.ts`,
 * que aceita Bearer.
 */
export async function POST(req: NextRequest) {
  const denied = await requireSupportWrite(); if (denied) return denied;
  const requestId = randomUUID();
  const auth = await requireRole("agent", { requestId, resource: "agenda" });
  if (!auth.ok) return auth.response;
  const t = (s: string) => traduzir(s, auth.user.idioma);
  const body = z.object({ event_type_id: z.uuid() }).strict().safeParse(await req.json().catch(() => null));
  if (!body.success) return fail("validation_failed", t("Consulta inválida."), 422, { requestId });
  const db = createAdminClient(); const ctx = { organization_id: auth.org.orgId, actor: { type: "user" as const, id: auth.user.id }, requestId };
  try {
    // Revalidar ator atual antes de qualquer rede. Não aceitar ator/org do body.
    await rpcDoServico(db, ctx, "fn_calendar_service_assert_actor", { p_role: "agent" });
    const result = await atualizarFontesDoServico(db, ctx.organization_id, body.data.event_type_id);
    await audit({ action: "agenda.service_refresh", actorUserId: auth.user.id, organizationId: ctx.organization_id, requestId, metadata: { complete: result.complete } });
    return ok(result, { requestId });
  } catch (e) {
    if (e instanceof ApiError) return fail(e.code, t(e.message), e.status, { requestId });
    return fail("internal_error", t("Não foi possível atualizar as fontes. O horário continua sem confirmação de disponibilidade."), 500, { requestId });
  }
}
