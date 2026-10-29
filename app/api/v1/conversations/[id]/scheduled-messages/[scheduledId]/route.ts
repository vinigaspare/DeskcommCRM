import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * DELETE /api/v1/conversations/[id]/scheduled-messages/[scheduledId] — cancela (Nautilus).
 *
 * Cancela a que ainda vai sair e dispensa a que falhou; as duas viram
 * `cancelled` com `cancel_reason = atendente`. A que já está saindo ou já saiu
 * devolve 409: o clique chegou tarde, e a tela precisa dizer isso.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string; scheduledId: string }>;
}

export async function DELETE(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "scheduled_messages" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user, org } = authz;
  const { id, scheduledId } = await params;

  const supabase = await createClient();
  const { data: conversa } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", id)
    .eq("organization_id", org.orgId)
    .maybeSingle();
  if (!conversa) return fail("not_found", t("Conversa não encontrada."), 404, { requestId });

  const admin = createAdminClient();
  // O UPDATE condicional é a trava: a rodada pode ter pegado a mensagem entre o
  // render e o clique.
  const { data: cancelada, error } = await admin
    .from("scheduled_messages")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancelled_by: user.id,
      cancel_reason: "atendente",
    })
    .eq("organization_id", org.orgId)
    .eq("conversation_id", id)
    .eq("id", scheduledId)
    .in("status", ["pending", "failed"])
    .select("id")
    .maybeSingle();
  if (error) return fail("internal_error", "Erro ao cancelar a mensagem agendada.", 500, { requestId });
  if (!cancelada) {
    const { data: existe } = await admin
      .from("scheduled_messages")
      .select("status")
      .eq("organization_id", org.orgId)
      .eq("conversation_id", id)
      .eq("id", scheduledId)
      .maybeSingle();
    if (existe) {
      return fail("scheduled_message_not_pending", t("Esta mensagem já saiu ou está saindo agora."), 409, { requestId });
    }
    return fail("not_found", t("Mensagem agendada não encontrada."), 404, { requestId });
  }

  void audit({
    action: "conversation.scheduled_message_cancelled",
    actorUserId: user.id,
    organizationId: org.orgId,
    resourceType: "scheduled_message",
    resourceId: scheduledId,
    requestId,
    metadata: { conversation_id: id },
  });
  return ok({ id: scheduledId, status: "cancelled" }, { requestId });
}
