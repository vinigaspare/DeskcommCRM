import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/chat-da-equipe/canais/[id]/lido — quem pediu leu o canal até agora.
 *
 * Nautilus. Zera as não lidas daquele canal no menu, inclusive as respostas em
 * fio e as menções. Não audita: abrir um canal não é ação de ninguém conferir.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { canalDaEmpresa } from "@/lib/chat-da-equipe/servidor";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const { id } = await params;
  const admin = createAdminClient();

  const canal = await canalDaEmpresa(admin, authz.org.orgId, id, authz.user.id);
  if (!canal) return fail("not_found", traduzir("Canal não encontrado.", authz.user.idioma), 404, { requestId });

  const lidoAte = new Date().toISOString();
  const { error } = await admin
    .from("team_chat_reads")
    .upsert(
      { organization_id: authz.org.orgId, canal_id: id, user_id: authz.user.id, lido_ate: lidoAte },
      { onConflict: "canal_id,user_id" },
    );
  if (error) return fail("internal_error", "Erro ao marcar como lido.", 500, { requestId });
  return ok({ canal_id: id, lido_ate: lidoAte }, { requestId });
}
