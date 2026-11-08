/**
 * POST /api/v1/agencia/remover — o dono tira a agência da empresa ativa
 * (Nautilus 6.10).
 *
 * Apaga a ligação com a agência e encerra todo vínculo de agência na empresa,
 * junto com os tokens de integração e os convites pendentes que as pessoas da
 * agência criaram nela (9940). Só admin que não é da agência remove; quem confere é o banco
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
  // Desde a 9940 a função também revoga os tokens de integração e os convites
  // pendentes das pessoas da agência; as contagens vão para o rastro do dono.
  const r = data as {
    agencia_id: string | null;
    vinculos_encerrados: number;
    tokens_revogados?: number;
    convites_revogados?: number;
  };
  const tokensRevogados = r.tokens_revogados ?? 0;
  const convitesRevogados = r.convites_revogados ?? 0;
  if (r.agencia_id || tokensRevogados || convitesRevogados)
    await audit({
      action: "agencia.removida",
      actorUserId: user.id,
      organizationId: org.orgId,
      resourceType: "organization",
      resourceId: org.orgId,
      requestId,
      metadata: {
        agencia_id: r.agencia_id,
        vinculos_encerrados: r.vinculos_encerrados,
        tokens_revogados: tokensRevogados,
        convites_revogados: convitesRevogados,
      },
    });
  return ok(
    {
      agencia_removida: Boolean(r.agencia_id),
      vinculos_encerrados: r.vinculos_encerrados,
      tokens_revogados: tokensRevogados,
      convites_revogados: convitesRevogados,
    },
    { requestId },
  );
}
