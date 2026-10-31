/**
 * GET/POST /api/v1/cron/instagram-vigia — confere as contas do Instagram e
 * mantém o aviso de cada uma na Central de avisos (Nautilus, Fase 5).
 *
 * A lógica mora em `lib/channels/instagram/vigia.ts`; esta rota só autentica,
 * chama e audita **quando houve efeito** (aviso aberto ou resolvido, conserto),
 * o critério de `tests/unit/cron-audita-so-quando-ha-efeito.test.ts`.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { rodarVigiaDoInstagram } from "@/lib/channels/instagram/vigia";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  const r = await rodarVigiaDoInstagram(createAdminClient());
  if (r.avisosAbertos > 0 || r.avisosResolvidos > 0 || r.consertos > 0) {
    void audit({
      action: "cron.instagram_vigia",
      requestId,
      bypassedRls: true,
      metadata: { ...r },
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
