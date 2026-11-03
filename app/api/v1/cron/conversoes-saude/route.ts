/**
 * GET/POST /api/v1/cron/conversoes-saude — o vigia do envio de eventos para as
 * plataformas (Nautilus 5.10).
 *
 * A lógica mora em `lib/conversoes/saude.ts`: por empresa com conexão ligada,
 * olha as últimas 24 horas do livro-razão e abre, atualiza ou resolve UM aviso
 * na Central (`conversao_alerta`) quando a autorização cai ou a recusa sobe.
 * Esta rota só autentica, chama e audita **quando houve efeito**, o critério de
 * `tests/unit/cron-audita-so-quando-ha-efeito.test.ts`.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { rodarVigiaDoEnvio } from "@/lib/conversoes/saude";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  try {
    const r = await rodarVigiaDoEnvio(createAdminClient());
    if (r.abertos > 0 || r.resolvidos > 0 || r.atualizados > 0) {
      void audit({
        action: "cron.conversoes_saude",
        requestId,
        bypassedRls: true,
        metadata: r,
      });
    }
    return ok(r, { requestId });
  } catch {
    return fail("internal_error", "Não foi possível conferir o envio agora.", 500, { requestId });
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
