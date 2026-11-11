import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/system/relogio/tick — uma batida do relógio.
 *
 * Auth: Bearer INTERNAL_SECRET (GitHub Actions / cron externo) OU sessão do
 * administrador da INSTALAÇÃO (platform admin com escrita). O tick roda as
 * tarefas de minuto de todas as empresas da instalação; admin de uma empresa
 * não é operador da instância, então o papel dele não basta.
 *
 * A resposta diz só quais tarefas rodaram e se deram certo. O detalhe de cada
 * uma (eventos pulados, erros, ids) é da instalação inteira e vai para o log do
 * servidor, nunca para quem chamou: o workflow do relógio imprime o corpo no
 * log do Actions.
 */
import { randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import {
  falhaDaEscritaDePlatformAdmin,
  requirePlatformAdminEscrita,
} from "@/lib/auth/requirePlatformAdmin";
import { loadAuthUser } from "@/lib/auth/server";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { executarTickDoRelogio } from "@/lib/relogio/executar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Comparação em TEMPO CONSTANTE, e não `includes()`.
 *
 * `===`/`includes` de string sai no primeiro byte diferente: medindo o tempo
 * da resposta dá para descobrir o segredo byte a byte. Numa rota que está em
 * `PUBLIC_PATHS` — ou seja, que responde a quem chegar, sem cookie — isso é
 * um oráculo aberto.
 *
 * A forma é a mesma do irmão `app/api/v1/system/agent/route.ts`, que usa o
 * MESMO segredo: `timingSafeEqual` LANÇA quando os tamanhos diferem, então o
 * curto-circuito de tamanho evita que um segredo do tamanho errado vire 500
 * em vez de 403.
 */
function bearerValido(req: NextRequest): boolean {
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length).trim() : "";
  const provided = bearer || (req.headers.get("x-cron-secret")?.trim() ?? "");
  if (!provided) return false;
  const accepted = [env.INTERNAL_CRON_SECRET, env.INTERNAL_SECRET].filter(Boolean);
  return accepted.some((expected) => {
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

/**
 * A sessão só dispara o tick se for do administrador da instalação, com escrita
 * (`scope = full`) e sem dívida de segundo fator: a mesma régua de
 * `system/update`. Admin de empresa recebe 403 como quem não tem sessão.
 */
async function recusaDaSessao(requestId: string): Promise<Response | null> {
  try {
    await requirePlatformAdminEscrita();
    return null;
  } catch (err) {
    return falhaDaEscritaDePlatformAdmin(err, requestId, "Cron secret missing or invalid.");
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const porSegredo = bearerValido(req);
  if (!porSegredo) {
    const recusa = await recusaDaSessao(requestId);
    if (recusa) return recusa;
  }

  try {
    const resultado = await executarTickDoRelogio();
    if (resultado.mexeu) {
      const user = porSegredo ? null : await loadAuthUser();
      void audit({
        action: "relogio.tick_run",
        actorUserId: user?.id,
        organizationId: null,
        bypassedRls: true,
        requestId,
        metadata: { tarefas: resultado.tarefas.map((t) => ({ id: t.id, ok: t.ok })) },
      });
    }
    return ok(
      { mexeu: resultado.mexeu, tarefas: resultado.tarefas.map((t) => ({ id: t.id, ok: t.ok })) },
      { requestId },
    );
  } catch (err) {
    logger.error("[relogio] tick falhou", { error: err instanceof Error ? err.message : String(err) });
    return fail("internal_error", "A batida do relógio falhou; o motivo está no log do servidor.", 500, { requestId });
  }
}

/** Alguns crons externos só sabem GET. Mesmo trabalho do POST. */
export async function GET(req: NextRequest): Promise<Response> {
  return POST(req);
}
