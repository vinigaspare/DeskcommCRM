/**
 * NAUTILUS (6.6, Fase 4): a nota das conversas que o agente atendeu.
 *
 * A cada 15 minutos, nas empresas que ligaram a nota em Acompanhar a IA: dá
 * nota às conversas paradas há 2 horas, até 5 por empresa. A lógica mora em
 * `lib/atendimento/nota-da-conversa.ts`, que também pula empresa parada.
 *
 * Rodada sem efeito não audita (CLAUDE.md §Audit log).
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { rodarNotaDasConversas } from "@/lib/atendimento/nota-da-conversa";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  try {
    const r = await rodarNotaDasConversas(createAdminClient(), { agora: new Date() });
    if (r.avaliadas > 0 || r.puladas > 0 || r.falharam > 0) {
      await audit({
        action: "cron.nota_da_conversa",
        resourceType: "conversations",
        requestId,
        bypassedRls: true,
        metadata: { ...r },
      });
    }
    return ok(r, { requestId });
  } catch (err) {
    logger.error("[cron/nota-da-conversa] rodada falhou", { error: err instanceof Error ? err.message : String(err), requestId });
    return fail("internal_error", "Falha na rodada da nota das conversas.", 500, { requestId });
  }
}

export const GET = handle;
export const POST = handle;
