/**
 * GET   /api/v1/settings/horario-atendimento — horário de funcionamento da empresa
 *       e a resposta de fora do horário.
 * PATCH /api/v1/settings/horario-atendimento — liga, desliga, troca horários e texto
 *       (manager+).
 *
 * Mesma forma de `settings/csat`: merge NÃO destrutivo do jsonb, e leitura que
 * falhou PARA a gravação (tratá-la como `{}` regravaria o settings inteiro).
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { foraDoHorarioEntradaSchema, lerConfigForaDoHorario } from "@/lib/atendimento/horario/config";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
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
  return {
    settings: ((data as { settings?: Record<string, unknown> } | null)?.settings ?? {}) as Record<
      string,
      unknown
    >,
  };
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "horario_atendimento" });
  if (!authz.ok) return authz.response;

  const lido = await lerSettings(authz.org.orgId);
  if ("error" in lido) return fail("internal_error", lido.error?.message ?? "", 500, { requestId });
  return ok(lerConfigForaDoHorario(lido.settings), { requestId });
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "horario_atendimento" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = foraDoHorarioEntradaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(
      "validation_failed",
      t(parsed.error.issues[0]?.message ?? "Dados inválidos."),
      422,
      { requestId, details: parsed.error.flatten().fieldErrors as Record<string, unknown> },
    );
  }
  const lido = await lerSettings(authz.org.orgId);
  if ("error" in lido) return fail("internal_error", lido.error?.message ?? "", 500, { requestId });

  // Cliente admin: a RLS de `organizations` só deixa platform admin escrever.
  const { error } = await mesclarSettingsDaOrganizacao(createAdminClient(), authz.org.orgId, { horario_atendimento: parsed.data });
  if (error) return fail("internal_error", error.message, 500, { requestId });

  void audit({
    action: "settings.horario_atendimento_updated",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "organization",
    resourceId: authz.org.orgId,
    requestId,
    metadata: {
      ativo: parsed.data.ativo,
      dias_abertos: parsed.data.dias.filter((d) => d !== null).length,
    },
  });

  return ok(parsed.data, { requestId });
}
