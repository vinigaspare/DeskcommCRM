/**
 * PATCH /api/v1/settings/nota-da-conversa — liga ou desliga a nota das conversas
 * do agente (Nautilus 6.6, Fase 4). Gerente para cima, como a tela Acompanhar a IA.
 *
 * A porta de `organizations.settings.nota_da_conversa`, no molde de
 * `settings/ligacao-ia`: merge que preserva as outras chaves do jsonb, e
 * leitura que falhou PARA a gravação. A nota gasta a chave de IA da empresa,
 * e por isso nasce desligada.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const corpoSchema = z.object({ ligada: z.boolean() }).strict();

export async function PATCH(req: NextRequest): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Dados inválidos."), 422, { requestId });

  const admin = createAdminClient();
  const { data, error: erroLeitura } = await admin.from("organizations").select("settings").eq("id", authz.org.orgId).maybeSingle();
  if (erroLeitura) return fail("internal_error", erroLeitura.message, 500, { requestId });
  const settings = ((data as { settings?: Record<string, unknown> } | null)?.settings ?? {}) as Record<string, unknown>;

  // Cliente admin: a RLS de `organizations` só deixa platform admin escrever.
  const { error } = await admin
    .from("organizations")
    .update({ settings: { ...settings, nota_da_conversa: { ligada: parsed.data.ligada } } })
    .eq("id", authz.org.orgId);
  if (error) return fail("internal_error", error.message, 500, { requestId });

  void audit({
    action: "conversation_review.toggled",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "organization",
    resourceId: authz.org.orgId,
    requestId,
    metadata: { ligada: parsed.data.ligada },
  });

  return ok({ ligada: parsed.data.ligada }, { requestId });
}
