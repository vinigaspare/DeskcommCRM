import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * Épico Operação Visível (F3) — POST: aplica uma proposta do flywheel como
 * versão NOVA do agente via publish-por-ponteiro (o clique É o gate humano).
 * Idempotência: proposta já aplicada → 409 (applied_at, migration 0053).
 */
import { createHash, randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyProposal, type ApplyProposalErrorCode } from "@/lib/ai/apply-proposal";

export const dynamic = "force-dynamic";

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HTTP_BY_CODE: Record<ApplyProposalErrorCode, number> = {
  proposal_not_found: 404,
  proposal_already_applied: 409,
  proposal_changed: 409,
  proposal_type_unsupported: 422,
  agent_not_published: 422,
  publish_failed: 422,
  internal_error: 500,
};

type Ctx = { params: Promise<{ id: string; pid: string }> };

/**
 * O corpo traz o texto que a tela mostrou: a aprovação vale para ele, e só para
 * ele (`lib/ai/apply-proposal.ts`). O teto é folgado para o maior conteúdo que
 * o destilador ou a ferramenta de memória gravam.
 */
const corpoSchema = z.object({ content: z.string().min(1).max(100_000) });

export async function POST(req: NextRequest, ctx: Ctx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id, pid } = await ctx.params;
  if (!UUID_RX.test(id) || !UUID_RX.test(pid)) {
    return fail("invalid_request", "id inválido.", 400, { requestId });
  }

  // Publicar versão é ato de admin — mesmo rank da rota de publish existente.
  const authz = await requireRole("admin", { requestId, resource: "flywheel_proposals" });
  if (!authz.ok) return authz.response;
  const { user: authUser, org } = authz;

  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) {
    return fail("validation_failed", "Envie o texto da proposta que a tela mostrou.", 422, { requestId });
  }
  // O rastro do que foi aprovado: o hash do texto que a pessoa viu.
  const contentSha256 = createHash("sha256").update(corpo.data.content, "utf8").digest("hex");

  const admin = createAdminClient();
  const result = await applyProposal(admin, {
    orgId: org.orgId,
    agentId: id,
    proposalId: pid,
    userId: authUser.id,
    conteudoVisto: corpo.data.content,
  });

  if (!result.ok) {
    return fail(result.code, result.message, HTTP_BY_CODE[result.code], { requestId });
  }

  if ("entryId" in result) {
    await audit({
      action: "ai.flywheel_proposal_applied",
      actorUserId: authUser.id,
      organizationId: org.orgId,
      resourceType: "flywheel_distiller_proposals",
      resourceId: pid,
      metadata: { agent_id: id, entry_id: result.entryId, content_sha256: contentSha256 },
    });
    return ok({ entry_id: result.entryId }, { requestId });
  }

  await audit({
    action: "ai.flywheel_proposal_applied",
    actorUserId: authUser.id,
    organizationId: org.orgId,
    resourceType: "flywheel_distiller_proposals",
    resourceId: pid,
    metadata: {
      agent_id: id,
      version_id: result.versionId,
      version_number: result.versionNumber,
      content_sha256: contentSha256,
    },
  });

  return ok(
    { version_id: result.versionId, version_number: result.versionNumber },
    { requestId },
  );
}
