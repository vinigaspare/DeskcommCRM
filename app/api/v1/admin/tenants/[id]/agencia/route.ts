/**
 * GET/PUT /api/v1/admin/tenants/:id/agencia — o dono da plataforma marca ou
 * desmarca uma empresa como agência (Nautilus 6.10).
 *
 * Só ele marca (decisão do Vinicius em 03/11/2026): a empresa ganha o painel da
 * agência e pode criar empresas de clientes a partir de um modelo. Desmarcar
 * não apaga as empresas já criadas nem os vínculos: a agência só deixa de criar
 * e de entrar.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  falhaDaEscritaDePlatformAdmin,
  type PlatformAdminContext,
  requirePlatformAdmin,
  requirePlatformAdminEscrita,
} from "@/lib/auth/requirePlatformAdmin";

export const dynamic = "force-dynamic";

const corpoSchema = z.object({ e_agencia: z.boolean() });

async function lerEstado(id: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.from("organizations").select("id, e_agencia").eq("id", id).maybeSingle();
  if (error) return { erro: true as const };
  if (!data) return { naoExiste: true as const };
  const { count } = await admin
    .from("agencia_empresas")
    .select("id", { count: "exact", head: true })
    .eq("agencia_id", id);
  return { e_agencia: Boolean((data as { e_agencia: boolean }).e_agencia), empresas: count ?? 0 };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const requestId = randomUUID();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", "Tenant not found", 404, { requestId });
  try {
    await requirePlatformAdmin();
  } catch (err) {
    return falhaDaEscritaDePlatformAdmin(err, requestId);
  }
  const estado = await lerEstado(id);
  if ("erro" in estado) return fail("internal_error", "Não foi possível ler a empresa.", 500, { requestId });
  if ("naoExiste" in estado) return fail("not_found", "Tenant not found", 404, { requestId });
  return ok(estado, { requestId });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const requestId = randomUUID();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", "Tenant not found", 404, { requestId });

  const supportDenied = await requireSupportWrite(id);
  if (supportDenied) return supportDenied;

  let adminCtx: PlatformAdminContext;
  try {
    adminCtx = await requirePlatformAdminEscrita();
  } catch (err) {
    return falhaDaEscritaDePlatformAdmin(err, requestId);
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail("validation_failed", "Invalid JSON body", 400, { requestId });
  }
  const parsed = corpoSchema.safeParse(raw);
  if (!parsed.success) return fail("validation_failed", "Dados inválidos", 400, { requestId });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organizations")
    .update({ e_agencia: parsed.data.e_agencia })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) return fail("internal_error", "Não foi possível gravar.", 500, { requestId });
  if (!data) return fail("not_found", "Tenant not found", 404, { requestId });

  await audit({
    action: "tenant.agencia_alterada",
    actorUserId: adminCtx.user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    organizationId: id,
    resourceType: "organization",
    resourceId: id,
    requestId,
    metadata: { e_agencia: parsed.data.e_agencia },
  });
  const estado = await lerEstado(id);
  return ok("erro" in estado || "naoExiste" in estado ? { e_agencia: parsed.data.e_agencia, empresas: 0 } : estado, {
    requestId,
  });
}
