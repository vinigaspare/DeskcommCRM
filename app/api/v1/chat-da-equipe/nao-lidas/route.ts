/**
 * GET /api/v1/chat-da-equipe/nao-lidas — o número do menu e as menções ainda não lidas.
 *
 * Nautilus. Consultada de tempos em tempos pelo contador do menu e pelo aviso
 * de menção. Só lê: o canal `geral` nasce na primeira visita à tela, não aqui.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { contagemDaPessoa } from "@/lib/chat-da-equipe/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  try {
    const { total, mencoes } = await contagemDaPessoa(createAdminClient(), authz.org.orgId, authz.user.id);
    return ok({ total, mencoes }, { requestId });
  } catch {
    return fail("internal_error", "Erro ao contar as não lidas.", 500, { requestId });
  }
}
