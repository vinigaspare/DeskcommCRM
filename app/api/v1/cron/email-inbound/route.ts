/**
 * GET/POST /api/v1/cron/email-inbound — lê as caixas de e-mail conectadas (Nautilus).
 *
 * A lógica mora em `lib/channels/email/rodada.ts`; esta rota só autentica,
 * chama e audita **quando houve efeito** (e-mail lido, pulado ou falha), o
 * critério de `tests/unit/cron-audita-so-quando-ha-efeito.test.ts`.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { rodarLeituraDeEmail } from "@/lib/channels/email/rodada";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  const r = await rodarLeituraDeEmail(createAdminClient());
  if (r.lidos > 0 || r.pulados > 0 || r.falhas > 0) {
    void audit({
      action: "cron.email_inbound",
      requestId,
      bypassedRls: true,
      metadata: { caixas: r.caixas, lidos: r.lidos, pulados: r.pulados, falhas: r.falhas, adiadas: r.adiadas },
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
