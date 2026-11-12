/**
 * NAUTILUS (Fase 2 do plano de paridade com a 3C): fecha o registro das
 * ligações que as pessoas fizeram pelo CRM.
 *
 * A cada minuto, procura no `GET /calls` do ramal de cada pessoa as ligações
 * dela que seguem abertas e grava duração, como terminou e a gravação. É o
 * caminho que vale quando a instalação não recebe o aviso da API4COM (sem
 * endereço público), e a rede de segurança quando o aviso se perde. A lógica
 * mora em `lib/voice/api4com/ligacao-humana.ts`, que também pula empresa parada.
 *
 * Rodada sem efeito não audita (CLAUDE.md §Audit log).
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { fecharLigacoesPelaLista } from "@/lib/voice/api4com/ligacao-humana";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  try {
    const r = await fecharLigacoesPelaLista(createAdminClient(), { agora: new Date() });
    if (r.fechadas > 0 || r.sem_retorno > 0 || r.falharam > 0) {
      await audit({
        action: "cron.ligacao_humana",
        resourceType: "voice_calls",
        requestId,
        bypassedRls: true,
        metadata: { ...r },
      });
    }
    return ok(r, { requestId });
  } catch (err) {
    logger.error("[cron/ligacao-humana] rodada falhou", { error: err instanceof Error ? err.message : String(err), requestId });
    return fail("internal_error", "Falha na rodada das ligações feitas pelo CRM.", 500, { requestId });
  }
}

export const GET = handle;
export const POST = handle;
