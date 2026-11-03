/**
 * GET/POST /api/v1/cron/conversoes-primeira-resposta — o vigia da primeira
 * resposta para as regras de "Eventos para as plataformas" (Nautilus 5.4).
 *
 * A lógica mora em `lib/conversoes/primeira-resposta.ts`. Esta rota só
 * autentica, chama e audita **quando houve efeito**, o critério de
 * `tests/unit/cron-audita-so-quando-ha-efeito.test.ts`.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { rodarPrimeiraResposta } from "@/lib/conversoes/primeira-resposta";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  try {
    const r = await rodarPrimeiraResposta(createAdminClient());
    if (r.pedidos > 0) {
      void audit({
        action: "cron.conversoes_primeira_resposta",
        requestId,
        bypassedRls: true,
        metadata: r,
      });
    }
    return ok(r, { requestId });
  } catch {
    return fail("internal_error", "Não foi possível procurar as primeiras respostas agora.", 500, { requestId });
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
