/**
 * GET   /api/v1/settings/menu-filas — o menu de filas na entrada da empresa.
 * PATCH /api/v1/settings/menu-filas — liga, desliga e troca mensagens e opções
 *       (manager+).
 *
 * Com o módulo `setores` desligado as duas respondem 404, como toda rota de setor:
 * o módulo desligado não tem regra de papel para responder. A tela diz como ligar.
 *
 * Mesma forma de `settings/csat`: merge NÃO destrutivo do jsonb, e leitura que falhou
 * PARA a gravação. O setor de cada opção é conferido na organização da sessão, nunca
 * no corpo: o client é o de service role, que ignora RLS.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { seSetoresDesligado } from "@/lib/atendimento/setores-modulo";
import { lerConfigMenuFilas, menuFilasEntradaSchema } from "@/lib/atendimento/menu-filas/config";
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
  const desligado = await seSetoresDesligado(requestId);
  if (desligado) return desligado;
  const authz = await requireRole("manager", { requestId, resource: "menu_filas" });
  if (!authz.ok) return authz.response;

  const lido = await lerSettings(authz.org.orgId);
  if ("error" in lido) return fail("internal_error", lido.error?.message ?? "", 500, { requestId });
  return ok(lerConfigMenuFilas(lido.settings), { requestId });
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;

  const requestId = randomUUID();
  const desligado = await seSetoresDesligado(requestId);
  if (desligado) return desligado;
  const authz = await requireRole("manager", { requestId, resource: "menu_filas" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = menuFilasEntradaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t(parsed.error.issues[0]?.message ?? "Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }

  const admin = createAdminClient();
  const idsDosSetores = parsed.data.opcoes.map((o) => o.setor_id);
  if (idsDosSetores.length > 0) {
    const { data: setores, error: erroDosSetores } = await admin
      .from("attendant_sectors")
      .select("id")
      .eq("organization_id", authz.org.orgId)
      .in("id", idsDosSetores);
    if (erroDosSetores) return fail("internal_error", erroDosSetores.message, 500, { requestId });
    if ((setores ?? []).length !== new Set(idsDosSetores).size) {
      return fail("validation_failed", t("Escolha um setor desta empresa em cada opção."), 422, { requestId });
    }
  }

  const lido = await lerSettings(authz.org.orgId);
  if ("error" in lido) return fail("internal_error", lido.error?.message ?? "", 500, { requestId });

  // Cliente admin: a RLS de `organizations` só deixa platform admin escrever.
  const { error } = await mesclarSettingsDaOrganizacao(admin, authz.org.orgId, { menu_filas: parsed.data });
  if (error) return fail("internal_error", error.message, 500, { requestId });

  void audit({
    action: "settings.menu_filas_updated",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "organization",
    resourceId: authz.org.orgId,
    requestId,
    metadata: { ativo: parsed.data.ativo, opcoes: parsed.data.opcoes.length },
  });

  return ok(parsed.data, { requestId });
}
