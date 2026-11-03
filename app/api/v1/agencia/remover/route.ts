/**
 * POST /api/v1/agencia/remover — o dono tira a agência da empresa ativa
 * (Nautilus 6.10).
 *
 * Apaga a ligação com a agência e encerra todo vínculo de agência na empresa.
 * Só admin que não é da agência remove; quem confere é o banco
 * (`fn_empresa_remover_agencia`). Depois disso a agência não entra mais.
 */
import { randomUUID } from "node:crypto";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST() {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "agencia_empresas" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;
  const t = (texto: string) => traduzir(texto, user.idioma);

  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("fn_empresa_remover_agencia", { p_actor: user.id, p_empresa: org.orgId });
  if (error) {
    if (/dono_required/.test(error.message ?? ""))
      return fail("dono_required", t("Só quem é dono da empresa remove a agência."), 403, { requestId });
    return fail("internal_error", t("Não foi possível remover a agência."), 500, { requestId });
  }
  const r = data as { agencia_id: string | null; vinculos_encerrados: number };
  if (r.agencia_id)
    await audit({
      action: "agencia.removida",
      actorUserId: user.id,
      organizationId: org.orgId,
      resourceType: "organization",
      resourceId: org.orgId,
      requestId,
      metadata: { agencia_id: r.agencia_id, vinculos_encerrados: r.vinculos_encerrados },
    });
  return ok({ agencia_removida: Boolean(r.agencia_id), vinculos_encerrados: r.vinculos_encerrados }, { requestId });
}
