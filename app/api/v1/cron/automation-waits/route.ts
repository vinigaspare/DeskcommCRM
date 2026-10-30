/**
 * GET/POST /api/v1/cron/automation-waits — uma rodada das esperas das automações (Nautilus).
 *
 * A lógica mora em `lib/automation/esperas.ts`; esta rota só autentica, chama e
 * audita **quando houve efeito**. Rodada que não retomou, não reagendou e não
 * cancelou nada não é mutação e não ocupa linha de auditoria (o critério que
 * `tests/unit/cron-audita-so-quando-ha-efeito.test.ts` varre no AST).
 *
 * Agendada 1×/min no `docker/scheduler/entrypoint.sh`: a espera mais curta é de
 * um minuto.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { rodarEsperas } from "@/lib/automation/esperas";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();

  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }

  const r = await rodarEsperas(createAdminClient());

  if (r.retomadas > 0 || r.reagendadas > 0 || r.canceladas > 0 || r.erros.length > 0) {
    void audit({
      action: "cron.automation_waits",
      requestId,
      bypassedRls: true,
      metadata: { retomadas: r.retomadas, reagendadas: r.reagendadas, canceladas: r.canceladas, erros: r.erros.length },
    });
  }

  return ok(r, { requestId });
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
