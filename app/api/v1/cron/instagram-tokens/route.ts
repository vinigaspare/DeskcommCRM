/**
 * GET/POST /api/v1/cron/instagram-tokens — renova os tokens das contas do
 * Instagram com 7 dias ou mais (Nautilus).
 *
 * A lógica e a trava contra renovação dupla moram em
 * `lib/channels/instagram/renovacao.ts`; esta rota só autentica, chama e
 * audita **quando houve efeito**, o critério de
 * `tests/unit/cron-audita-so-quando-ha-efeito.test.ts`.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { rodarRenovacaoDoInstagram } from "@/lib/channels/instagram/renovacao";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  const r = await rodarRenovacaoDoInstagram(createAdminClient());
  if (r.renovadas > 0 || r.falhas > 0) {
    void audit({
      action: "cron.instagram_tokens",
      requestId,
      bypassedRls: true,
      metadata: { contas: r.contas, renovadas: r.renovadas, falhas: r.falhas },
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
