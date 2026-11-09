import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/admin/lgpd/requests/[id]/approve
 *
 * O administrador da instalação aprova a anonimização da EMPRESA INTEIRA
 * (`store_redact`, escopo tenant), que a Nuvemshop pede quando a loja
 * desinstala o app. É o único emissor do evento com a marca que o worker
 * confere (`lib/lgpd/aprovacao-da-plataforma.ts`); a aprovação da própria
 * empresa recusa este tipo.
 *
 * Auth: platform admin com escopo de escrita e segundo fator em dia
 * (`requirePlatformAdminEscrita`). A organização sai da LINHA do pedido, nunca
 * do corpo. Header `Idempotency-Key` obrigatório. Só pedido `received`.
 */
import { createHash, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import {
  falhaDaEscritaDePlatformAdmin,
  requirePlatformAdminEscrita,
  type PlatformAdminContext,
} from "@/lib/auth/requirePlatformAdmin";
import {
  exigeAprovacaoDaPlataforma,
  ORIGEM_DA_APROVACAO_DA_PLATAFORMA,
} from "@/lib/lgpd/aprovacao-da-plataforma";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  approved_reason: z.string().trim().min(10).max(500),
});

const idSchema = z.string().uuid();

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();

  let adminCtx: PlatformAdminContext;
  try {
    adminCtx = await requirePlatformAdminEscrita();
  } catch (err) {
    return falhaDaEscritaDePlatformAdmin(err, requestId, "Platform admin required.");
  }

  const idempotencyKey = req.headers.get("Idempotency-Key") ?? req.headers.get("idempotency-key");
  if (!idempotencyKey || idempotencyKey.length > 200) {
    return fail("missing_idempotency_key", "Header Idempotency-Key é obrigatório.", 422, {
      requestId,
    });
  }

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return fail("not_found", "Solicitação não encontrada.", 404, { requestId });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return fail("invalid_request", "Body JSON inválido.", 400, { requestId });
  }
  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return fail("validation_failed", "Parâmetros inválidos.", 422, {
      details: parsed.error.flatten(),
      requestId,
    });
  }
  const { approved_reason } = parsed.data;

  const admin = createAdminClient();

  // Cross-tenant de propósito: o pedido é procurado pelo id, e a organização
  // vem da linha encontrada (fonte confiável), nunca do corpo.
  const { data: pedido, error: pedidoErr } = await admin
    .from("lgpd_requests")
    .select("id, organization_id, request_type, scope, status, emergency, due_at, request_payload")
    .eq("id", id)
    .maybeSingle();
  if (pedidoErr) {
    return fail("internal_error", pedidoErr.message, 500, { requestId });
  }
  if (!pedido) {
    return fail("not_found", "Solicitação não encontrada.", 404, { requestId });
  }
  const orgId: string = pedido.organization_id;

  // Repetição do mesmo clique: devolve o que já foi respondido.
  const endpoint = `/api/v1/admin/lgpd/requests/${id}/approve`;
  const { data: chaveExistente } = await admin
    .from("idempotency_keys")
    .select("id, response_body")
    .eq("organization_id", orgId)
    .eq("key", idempotencyKey)
    .eq("endpoint", endpoint)
    .maybeSingle();
  if (chaveExistente) {
    return ok(chaveExistente.response_body as Record<string, unknown>, { requestId });
  }

  if (!exigeAprovacaoDaPlataforma(pedido)) {
    return fail(
      "conflict",
      "Esta solicitação é aprovada pela própria empresa, na tela de LGPD dela.",
      409,
      { requestId },
    );
  }
  if (pedido.status !== "received") {
    return fail(
      "conflict",
      `Solicitação está em status '${pedido.status}': apenas 'received' pode ser aprovada.`,
      409,
      { requestId },
    );
  }

  // A troca de estado é condicional: dois cliques simultâneos não emitem dois
  // eventos. Quem não achou a linha em `received` perdeu a corrida.
  const { data: movido, error: moverErr } = await admin
    .from("lgpd_requests")
    .update({ status: "processing", updated_at: new Date().toISOString() })
    .eq("organization_id", orgId)
    .eq("id", id)
    .eq("status", "received")
    .select("id")
    .maybeSingle();
  if (moverErr) {
    return fail("internal_error", moverErr.message, 500, { requestId });
  }
  if (!movido) {
    return fail("conflict", "A solicitação já saiu de 'received'.", 409, { requestId });
  }

  const payloadDoPedido =
    typeof pedido.request_payload === "object" && pedido.request_payload !== null
      ? (pedido.request_payload as Record<string, unknown>)
      : {};

  const { error: emitErr } = await admin.rpc("emit_event", {
    p_event_type: "lgpd.redact_received",
    p_entity_kind: "lgpd_request",
    p_entity_id: id,
    p_payload: {
      request_id: id,
      organization_id: orgId,
      scope: "tenant",
      emergency: pedido.emergency === true,
      expected_contacts_count: payloadDoPedido["expected_contacts_count"] ?? null,
      manually_approved: true,
      approved_by: adminCtx.user.id,
      approved_reason,
      aprovacao: ORIGEM_DA_APROVACAO_DA_PLATAFORMA,
      due_at: pedido.due_at,
    } as unknown as Record<string, unknown>,
    p_metadata: { manually_approved: true, idempotency_key: idempotencyKey },
    p_organization_id: orgId,
  });

  if (emitErr) {
    // Sem o evento o worker nunca roda: o pedido volta a esperar o clique, em
    // vez de ficar `processing` sem ninguém para processar.
    logger.error("[admin-lgpd-approve] emit_event falhou", {
      request_id: id,
      error: emitErr.message,
    });
    await admin
      .from("lgpd_requests")
      .update({ status: "received", updated_at: new Date().toISOString() })
      .eq("organization_id", orgId)
      .eq("id", id)
      .eq("status", "processing");
    return fail("internal_error", "Não foi possível iniciar a anonimização. Tente de novo.", 500, {
      requestId,
    });
  }

  void audit({
    action: "lgpd.manually_approved",
    actorUserId: adminCtx.user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    organizationId: orgId,
    resourceType: "lgpd_request",
    resourceId: id,
    requestId,
    metadata: {
      approved_reason,
      idempotency_key: idempotencyKey,
      request_type: pedido.request_type,
      via: "platform_admin",
    },
  });

  const responseBody = { request_id: id, status: "processing" };
  await admin
    .from("idempotency_keys")
    .insert({
      organization_id: orgId,
      key: idempotencyKey,
      endpoint,
      request_hash: createHash("sha256")
        .update(JSON.stringify({ id, approved_reason }))
        .digest("hex"),
      response_body: responseBody as unknown as Record<string, unknown>,
      status_code: 200,
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    })
    .select("id")
    .single();

  return ok(responseBody, { requestId });
}
