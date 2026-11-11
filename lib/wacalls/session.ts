/**
 * Resolve a sessão WaCalls pareada de uma organização — helper compartilhado
 * pelas rotas `app/api/v1/voice/*`. Nunca aceita `channel_session_id`/
 * `wacalls_session_id` vindo do body: sempre relido do banco, escopado pela
 * org da sessão autenticada.
 *
 * O id gravado só é escrito pelo servidor (gatilho da migration 9956). Quem
 * passa o cliente do WaCalls ganha a segunda conferência: a sessão com esse id,
 * na lista do serviço, tem o nome desta organização. Se o nome afirma outra
 * empresa, a sessão não é usada.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import type { WacallsSessionInfo } from "./client";
import { sessaoEhDeOutraEmpresa } from "./nome-da-sessao";

export interface WacallsSessionRow {
  channelSessionId: string;
  wacallsSessionId: string;
}

export async function resolveWacallsSession(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  organizationId: string,
  conferirCom?: { listSessions(): Promise<Pick<WacallsSessionInfo, "id" | "name">[]> },
): Promise<WacallsSessionRow | null> {
  const { data } = await supabase
    .from("channel_sessions")
    .select("id, wacalls_session_id")
    .eq("organization_id", organizationId)
    .eq("provider", "wacalls")
    .is("archived_at", null)
    .maybeSingle();
  const row = data as { id: string; wacalls_session_id: string | null } | null;
  if (!row?.wacalls_session_id) return null;

  if (conferirCom) {
    let nome: string | null = null;
    try {
      nome = (await conferirCom.listSessions()).find((s) => s.id === row.wacalls_session_id)?.name ?? null;
    } catch (err) {
      // Sem a lista, vale o id gravado: só o servidor o grava.
      logger.warn("wacalls: lista de sessões indisponível na conferência do dono", {
        organization_id: organizationId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    if (sessaoEhDeOutraEmpresa(nome, organizationId)) {
      logger.error("wacalls: sessão gravada pertence a outra organização; não usada", {
        organization_id: organizationId,
        channel_session_id: row.id,
      });
      return null;
    }
  }

  return { channelSessionId: row.id, wacallsSessionId: row.wacalls_session_id };
}
