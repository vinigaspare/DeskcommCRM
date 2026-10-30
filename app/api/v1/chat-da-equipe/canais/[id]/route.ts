import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * PATCH /api/v1/chat-da-equipe/canais/[id] — arquiva ou desarquiva (`{ arquivado }`).
 *
 * Nautilus. Quem criou o canal arquiva; gerente e acima arquivam qualquer um.
 * Arquivado some da lista e não recebe mensagem, mas o histórico fica. Voltar
 * esbarra no nome: se um canal ativo já usa o mesmo, o pedido é recusado.
 * Conversa direta não se arquiva: ela é das duas pessoas, não de quem criou.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { roleAtLeast } from "@/lib/auth/types";
import { canalAlteracaoSchema, type CanalDoChat } from "@/lib/chat-da-equipe/regras";
import { COLUNAS_DO_CANAL, canalDaEmpresa } from "@/lib/chat-da-equipe/servidor";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;

  const parsed = canalAlteracaoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Dados inválidos."), 422, { requestId });
  const admin = createAdminClient();

  const canal = await canalDaEmpresa(admin, authz.org.orgId, id, authz.user.id);
  if (!canal) return fail("not_found", t("Canal não encontrado."), 404, { requestId });
  if (canal.tipo === "direta") {
    return fail("validation_failed", t("Conversa direta não se arquiva."), 422, { requestId });
  }
  if (canal.criado_por !== authz.user.id && !roleAtLeast(authz.org.role, "manager")) {
    return fail("forbidden", t("Só quem criou o canal ou um gerente pode arquivá-lo."), 403, { requestId });
  }

  const arquivar = parsed.data.arquivado;
  if (arquivar === (canal.arquivado_em !== null)) return ok({ ...canal }, { requestId });

  const { data, error } = await admin
    .from("team_chat_channels")
    .update(
      arquivar
        ? { arquivado_em: new Date().toISOString(), arquivado_por: authz.user.id }
        : { arquivado_em: null, arquivado_por: null },
    )
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .select(COLUNAS_DO_CANAL)
    .single();
  if (error || !data) {
    if (error?.code === "23505") {
      return fail("state_conflict", t("Já existe um canal ativo com esse nome."), 409, { requestId });
    }
    return fail("internal_error", "Erro ao alterar o canal.", 500, { requestId });
  }

  void audit({
    action: arquivar ? "team_chat.channel_archived" : "team_chat.channel_unarchived",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "team_chat_channel",
    resourceId: id,
    requestId,
    metadata: { nome: canal.nome },
  });
  return ok(data as CanalDoChat, { requestId });
}
