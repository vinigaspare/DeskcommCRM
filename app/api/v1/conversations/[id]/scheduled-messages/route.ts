import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/conversations/[id]/scheduled-messages — as mensagens agendadas da conversa
 *      que ainda importam ao atendente: para sair, saindo e as que falharam.
 * POST /api/v1/conversations/[id]/scheduled-messages — agenda uma mensagem (Nautilus).
 *
 * A tabela é server-only (RLS sem policy): a conversa é conferida pela sessão,
 * com RLS, e só depois o cliente de serviço lê ou grava, sempre com o
 * `organization_id` da sessão. O envio é da rodada `cron/scheduled-messages`.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { REPETICOES, TAMANHO_MAXIMO, validarHorario } from "@/lib/mensagens-agendadas/regras";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const COLUNAS_DA_AGENDADA =
  "id, conversation_id, body, send_at, status, cancel_if_replied, error_message, created_by, created_at, repeticao";

const Corpo = z.object({
  body: z.string().trim().min(1).max(TAMANHO_MAXIMO),
  send_at: z.string().datetime({ offset: true }),
  cancel_if_replied: z.boolean().optional().default(true),
  /** Nautilus: `semanal` cria a próxima 7 dias depois de cada envio. */
  repeticao: z.enum(REPETICOES).nullable().optional().default(null),
});

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "scheduled_messages" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { org } = authz;
  const { id } = await params;

  const supabase = await createClient();
  const { data: conversa } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", id)
    .eq("organization_id", org.orgId)
    .maybeSingle();
  if (!conversa) return fail("not_found", t("Conversa não encontrada."), 404, { requestId });

  const { data, error } = await createAdminClient()
    .from("scheduled_messages")
    .select(COLUNAS_DA_AGENDADA)
    .eq("organization_id", org.orgId)
    .eq("conversation_id", id)
    .in("status", ["pending", "sending", "failed"])
    .order("send_at", { ascending: true });
  if (error) return fail("internal_error", "Erro ao listar mensagens agendadas.", 500, { requestId });
  return ok(data ?? [], { requestId });
}

export async function POST(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "scheduled_messages" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user, org } = authz;
  const { id } = await params;

  const parsed = Corpo.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const sendAt = new Date(parsed.data.send_at);
  const horario = validarHorario(sendAt, new Date());
  if (horario === "cedo_demais") {
    return fail("send_at_too_soon", t("Escolha um horário pelo menos 1 minuto à frente."), 422, { requestId });
  }
  if (horario === "longe_demais") {
    return fail("send_at_too_far", t("Escolha um horário dentro dos próximos 90 dias."), 422, { requestId });
  }

  const supabase = await createClient();
  const { data: conversa } = await supabase
    .from("conversations")
    .select("id, contact_id")
    .eq("id", id)
    .eq("organization_id", org.orgId)
    .maybeSingle();
  if (!conversa) return fail("not_found", t("Conversa não encontrada."), 404, { requestId });

  const { data, error } = await createAdminClient()
    .from("scheduled_messages")
    .insert({
      organization_id: org.orgId,
      conversation_id: id,
      contact_id: (conversa as { contact_id: string }).contact_id,
      body: parsed.data.body,
      send_at: sendAt.toISOString(),
      cancel_if_replied: parsed.data.cancel_if_replied,
      created_by: user.id,
      repeticao: parsed.data.repeticao,
    })
    .select(COLUNAS_DA_AGENDADA)
    .single();
  if (error || !data) return fail("internal_error", "Erro ao agendar a mensagem.", 500, { requestId });

  void audit({
    action: "conversation.message_scheduled",
    actorUserId: user.id,
    organizationId: org.orgId,
    resourceType: "scheduled_message",
    resourceId: (data as { id: string }).id,
    requestId,
    metadata: {
      conversation_id: id,
      send_at: sendAt.toISOString(),
      cancel_if_replied: parsed.data.cancel_if_replied,
      repeticao: parsed.data.repeticao,
    },
  });
  return ok(data, { requestId, status: 201 });
}
