/**
 * GET /api/v1/settings/macros — as macros da empresa (Nautilus). Atendente lê: é
 *     ele quem dispara na Inbox.
 * PUT /api/v1/settings/macros — grava a lista inteira (manager+).
 *
 * Mesma forma de `settings/assinatura`: merge NÃO destrutivo do jsonb, e leitura
 * que falhou PARA a gravação (tratá-la como `{}` regravaria o settings inteiro).
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { lerMacros, macrosEntradaSchema } from "@/lib/macros/regras";
import { createAdminClient } from "@/lib/supabase/admin";
import { mesclarSettingsDaOrganizacao } from "@/lib/organizacoes/settings";

export const dynamic = "force-dynamic";

async function lerSettings(orgId: string) {
  const { data, error } = await createAdminClient()
    .from("organizations")
    .select("settings")
    .eq("id", orgId)
    .maybeSingle();
  if (error) return { error };
  return { settings: ((data as { settings?: Record<string, unknown> } | null)?.settings ?? {}) as Record<string, unknown> };
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "macros" });
  if (!authz.ok) return authz.response;

  const lido = await lerSettings(authz.org.orgId);
  if ("error" in lido) return fail("internal_error", lido.error?.message ?? "", 500, { requestId });
  return ok(lerMacros(lido.settings), { requestId });
}

export async function PUT(req: NextRequest): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "macros" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = macrosEntradaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const lido = await lerSettings(authz.org.orgId);
  if ("error" in lido) return fail("internal_error", lido.error?.message ?? "", 500, { requestId });

  // Cliente admin: a RLS de `organizations` só deixa platform admin escrever.
  const { error } = await mesclarSettingsDaOrganizacao(createAdminClient(), authz.org.orgId, { macros: parsed.data.macros });
  if (error) return fail("internal_error", error.message, 500, { requestId });

  void audit({
    action: "settings.macros_updated",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "organization",
    resourceId: authz.org.orgId,
    requestId,
    // Nomes e tipos de passo, nunca o texto das mensagens.
    metadata: {
      macros: parsed.data.macros.map((m) => ({ nome: m.nome, passos: m.passos.map((p) => p.tipo) })),
    },
  });

  return ok(parsed.data.macros, { requestId });
}
