/**
 * NAUTILUS (6.3 do pós-virada): os toques vencidos da recuperação de lead.
 *
 * De hora em hora. Cada agenda ativa com toque vencido recebe UM toque, com o
 * canal escolhido na hora pela P7 (WhatsApp só para quem já conversou, e-mail
 * com descadastro, tarefa de ligação), só entre 9h e 20h no fuso da empresa e
 * só em empresa ativa. A regra inteira mora em `lib/recuperacao/rodada.ts`.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { logger } from "@/lib/logger";
import { idsDeOrgsParadas } from "@/lib/organizacao/operante";
import { rodarRecuperacao } from "@/lib/recuperacao/rodada";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  const admin = createAdminClient();
  try {
    const resumo = await rodarRecuperacao(admin, {
      agora: new Date(),
      orgsParadas: new Set(await idsDeOrgsParadas(admin)),
      requestId,
    });
    // Cada toque já audita o seu; a rodada só audita quando fechou agenda sem toque.
    if (resumo.fechadas > 0) {
      await audit({
        action: "recuperacao.agendas_fechadas",
        resourceType: "lead_recovery",
        requestId,
        metadata: { fechadas: resumo.fechadas, examinadas: resumo.examinadas },
      });
    }
    return ok(resumo, { requestId });
  } catch (err) {
    logger.error("[recuperacao-de-lead] rodada falhou", {
      error: err instanceof Error ? err.message : String(err),
      requestId,
    });
    return fail("internal_error", "Falha na rodada da recuperação.", 500, { requestId });
  }
}

export const GET = handle;
export const POST = handle;
