/**
 * POST /api/v1/agencia/empresas/:id/entrar — admin da agência entra numa
 * empresa que a agência criou (Nautilus 6.10).
 *
 * Cria o vínculo de agência dela na empresa do cliente, ou reativa o que a saída
 * da agência encerrou. Quem confere é o banco (`fn_agencia_entrar`): a pessoa é
 * admin de verdade de uma agência que está ligada a esta empresa. Empresa que já
 * removeu a agência recusa, e quem foi revogado na empresa só volta por convite da
 * Equipe. A troca da empresa ativa é da tela, depois.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { lerAgenciaDaSessao } from "@/lib/nautilus/agencia/agencia";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "agencia_empresas" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;
  const t = (texto: string) => traduzir(texto, user.idioma);

  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success)
    return fail("validation_failed", t("Empresa inválida."), 422, { requestId });

  const admin = createAdminClient();
  const agencia = await lerAgenciaDaSessao(admin, user.id, org.orgId);
  if (!agencia.ok)
    return fail("agencia_required", t("Só quem administra a agência entra nas empresas dela."), 403, { requestId });

  // A empresa precisa ser DESTA agência (a ativa), não de outra que a pessoa também administre.
  const { data: ligacao } = await admin
    .from("agencia_empresas")
    .select("id")
    .eq("agencia_id", agencia.agenciaId)
    .eq("organization_id", id)
    .maybeSingle();
  if (!ligacao) return fail("not_found", t("Esta empresa não é desta agência."), 404, { requestId });

  const { data, error } = await admin.rpc("fn_agencia_entrar", { p_actor: user.id, p_empresa: id });
  if (error) {
    if (/agencia_required/.test(error.message ?? ""))
      return fail("agencia_required", t("Só quem administra a agência entra nas empresas dela."), 403, { requestId });
    if (/vinculo_revogado_pelo_dono/.test(error.message ?? ""))
      return fail(
        "vinculo_revogado_pelo_dono",
        t("Seu acesso a esta empresa foi revogado. Para voltar, peça um convite na Equipe da empresa."),
        403,
        { requestId },
      );
    return fail("internal_error", t("Não foi possível entrar na empresa."), 500, { requestId });
  }
  const r = data as { id: string; changed: boolean };
  if (r.changed)
    await audit({
      action: "agencia.entrou",
      actorUserId: user.id,
      organizationId: id,
      resourceType: "user_organization",
      resourceId: r.id,
      requestId,
      metadata: { agencia_id: agencia.agenciaId },
    });
  return ok({ empresa_id: id, vinculo_criado: r.changed }, { requestId });
}
