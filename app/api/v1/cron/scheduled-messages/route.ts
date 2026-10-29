/**
 * GET/POST /api/v1/cron/scheduled-messages — uma rodada da mensagem agendada (Nautilus).
 *
 * A lógica mora em `lib/mensagens-agendadas/rodada.ts`; esta rota só autentica,
 * chama e audita **quando houve efeito**. Rodada que não enviou, não cancelou e
 * não falhou nada não é mutação e não ocupa linha de auditoria (o critério que
 * `tests/unit/cron-audita-so-quando-ha-efeito.test.ts` varre no AST).
 *
 * Agendada 1×/min no `docker/scheduler/entrypoint.sh`: o atendente escolhe o
 * minuto, e uma varredura mais lenta mandaria a confirmação das 9h às 9h05.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { rodarMensagensAgendadas } from "@/lib/mensagens-agendadas/rodada";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();

  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }

  const r = await rodarMensagensAgendadas(createAdminClient());

  if (r.enviadas > 0 || r.canceladas > 0 || r.falhas > 0 || r.erros.length > 0) {
    void audit({
      action: "cron.scheduled_messages",
      requestId,
      bypassedRls: true,
      metadata: { enviadas: r.enviadas, canceladas: r.canceladas, falhas: r.falhas, erros: r.erros.length },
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
