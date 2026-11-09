/**
 * A outra metade do teto diário da automação (`checkDailyLimit`, em
 * `./throttle.ts`): contar o que ela mandou.
 *
 * Mora fora de `throttle.ts` de propósito: aquele módulo é substituído inteiro
 * nos testes das ações, e a contagem tem de existir mesmo assim.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { registrarEnvioNoLedger } from "@/lib/agent-engine/pacing/ledger-supabase";
import { logger } from "@/lib/logger";

/**
 * Conta no `pacing_ledger` a mensagem que a automação acabou de mandar.
 *
 * Sem isto o teto de `checkDailyLimit` só enxergaria o que os OUTROS caminhos mandaram. Conta
 * o que saiu ou está saindo; `failed` e `queued` (ainda não saiu) ficam de fora.
 * Nunca lança: a mensagem já foi enviada, e derrubar a ação depois do envio
 * faria a regra mandar de novo.
 */
export async function contarEnvioDaAutomacao(
  admin: SupabaseClient,
  organizationId: string,
  channelSessionId: string,
  mensagem: { status?: string | null } | null | undefined,
  quando: Date = new Date(),
): Promise<void> {
  const status = mensagem?.status ?? null;
  if (!status || status === "failed" || status === "queued") return;
  try {
    await registrarEnvioNoLedger(admin, organizationId, channelSessionId, quando);
  } catch (err) {
    logger.warn("[automation.throttle] envio da automação não contabilizado no ritmo do número", {
      organizationId,
      channelSessionId,
      causa: err instanceof Error ? err.message : String(err),
    });
  }
}
