/**
 * GET/POST /api/v1/cron/passagem-na-abertura — no horário da equipe, passa para
 * ela a conversa que o agente no modo `fora` atendeu e que ficou sem desfecho.
 *
 * A regra mora em `lib/agent-engine/agent/passagem-na-abertura.ts`; esta rota
 * só autoriza, roda e audita. Agente sem a passagem ligada: nada acontece.
 *
 * ## Por que 5 em 5 minutos
 *
 * A passagem é "às 8h" para a equipe, e cinco minutos de atraso sobre a
 * abertura não mudam nada para quem escreveu à noite. Rodar a cada minuto seria
 * 60 varreduras por hora em toda instalação para um recurso que poucas ligam.
 *
 * Auth: mesmo contrato dos demais crons (Bearer INTERNAL_CRON_SECRET|
 * INTERNAL_SECRET, fail-closed). Audita SÓ quando passou alguma conversa ou
 * falhou (`tests/unit/cron-audita-so-quando-ha-efeito.test.ts`).
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import { createLogger } from "@/lib/agent-engine/obs/logger";
import {
  passarNaAberturaDaEquipe,
  type ResultadoDaPassagemNaAbertura,
} from "@/lib/agent-engine/agent/passagem-na-abertura";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();

  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }

  let resultado: ResultadoDaPassagemNaAbertura;
  try {
    resultado = await passarNaAberturaDaEquipe(getRequestPool(), new Date(), createLogger());
  } catch (err) {
    logger.error("[passagem-na-abertura] varredura falhou", {
      error: err instanceof Error ? err.message : String(err),
      requestId,
    });
    return fail("internal_error", "Failed to scan conversations.", 500, { requestId });
  }

  // Cada passagem já grava a sua linha em `passagens_de_atendimento` e o aviso
  // na Central. A linha da rodada diz que foi a abertura do horário da equipe,
  // e só existe quando a rodada teve efeito.
  if (resultado.passadas > 0 || resultado.falhas > 0) {
    void audit({
      action: "conversation.handoff_team_hours_run",
      organizationId: null,
      bypassedRls: true,
      metadata: { ...resultado },
      requestId,
    });
  }

  return ok(resultado, { requestId });
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
