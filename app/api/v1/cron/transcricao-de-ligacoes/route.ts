/**
 * NAUTILUS: transcreve as ligações da equipe nas empresas que ligaram "Gravar e
 * transcrever" em Chamadas.
 *
 * A cada 2 minutos, até 2 ligações atendidas e fechadas por rodada: guarda o
 * áudio na pasta da empresa e grava o texto na ligação. A lógica mora em
 * `lib/voice/transcricao/transcrever.ts`, que também pula empresa parada.
 *
 * Rodada sem efeito não audita (CLAUDE.md §Audit log).
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { getSkillsPool } from "@/lib/ai/skills/db";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { depsPadrao, rodarTranscricaoDasLigacoes } from "@/lib/voice/transcricao/transcrever";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  try {
    const admin = createAdminClient();
    const r = await rodarTranscricaoDasLigacoes(admin, depsPadrao(admin, getSkillsPool()));
    if (r.prontas > 0 || r.sem_audio > 0 || r.falharam > 0) {
      await audit({
        action: "cron.transcricao_de_ligacoes",
        resourceType: "voice_calls",
        requestId,
        bypassedRls: true,
        metadata: { ...r },
      });
    }
    return ok(r, { requestId });
  } catch (err) {
    logger.error("[cron/transcricao-de-ligacoes] rodada falhou", { error: err instanceof Error ? err.message : String(err), requestId });
    return fail("internal_error", "Falha na rodada da transcrição das ligações.", 500, { requestId });
  }
}

export const GET = handle;
export const POST = handle;
