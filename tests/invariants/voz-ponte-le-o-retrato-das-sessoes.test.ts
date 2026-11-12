import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { despacharEventoWacalls } from "@/lib/wacalls/events-bridge";
import type { WacallsSessionMap } from "@/lib/wacalls/events-bridge";

import { GOV_ORG, seedGov, sql } from "./gov-helpers";

/**
 * A PONTE LÊ O RETRATO DAS SESSÕES.
 *
 * O WaCalls manda `session-list` a todo assinante novo do stream, e a ponte o
 * ignorava contando com um `auth-state` periódico que, medido em 12/11/2026, não
 * existe. Pareamento feito com a ponte caída ficava invisível ao CRM. Prova, no
 * Postgres real:
 *   - sessão pareada no retrato marca `wacalls_paired_at` e WORKING;
 *   - sessão do retrato que não é desta instalação não toca em nada;
 *   - sessão não pareada no retrato não desfaz o pareamento (só o
 *     `logged_out` incremental desfaz).
 *
 * Arquivo novo porque `tests/invariants/**` antigo está congelado.
 */

const SESSAO = "cccccccc-2222-4000-8000-0000000003a0";
const UPSTREAM = "wacalls-sessao-do-retrato";

const PORTA = process.env.TEST_DB_PORT ?? "54329";
const pool = new pg.Pool({ connectionString: `postgres://postgres:postgres@127.0.0.1:${PORTA}/postgres`, max: 2 });
afterAll(() => pool.end());

const logMudo = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined } as unknown as Parameters<
  typeof despacharEventoWacalls
>[3];

function despachar(ev: Record<string, unknown>): Promise<void> {
  return despacharEventoWacalls(pool, new Map<string, WacallsSessionMap>(), JSON.stringify(ev), logMudo);
}

async function linha() {
  const { rows } = await pool.query<{ status: string; wacalls_paired_at: string | null }>(
    "select status, wacalls_paired_at from channel_sessions where id = $1",
    [SESSAO],
  );
  return rows[0]!;
}

beforeAll(() => {
  seedGov();
  sql(`
    insert into public.channel_sessions
      (id, organization_id, provider, wacalls_session_id, status, webhook_secret_encrypted)
      values ('${SESSAO}', '${GOV_ORG}', 'wacalls', '${UPSTREAM}', 'STARTING', '\\x00'::bytea)
      on conflict (id) do update set wacalls_session_id = excluded.wacalls_session_id,
                                     wacalls_paired_at = null, status = 'STARTING';
  `);
});

describe("ponte do WaCalls: o retrato das sessões (session-list)", () => {
  it("sessão de outra instalação no retrato não toca em nada", async () => {
    await despachar({ type: "session-list", sessions: [{ id: "de-outra-instalacao", paired: true, state: "open" }] });
    expect(await linha()).toMatchObject({ status: "STARTING", wacalls_paired_at: null });
  });

  it("⭐ sessão pareada no retrato marca o pareamento que a ponte perdeu", async () => {
    await despachar({ type: "session-list", sessions: [{ id: UPSTREAM, name: "org_x", paired: true, state: "open" }] });
    const l = await linha();
    expect(l.status).toBe("WORKING");
    expect(l.wacalls_paired_at).not.toBeNull();
  });

  it("sessão não pareada no retrato não desfaz o pareamento", async () => {
    await despachar({ type: "session-list", sessions: [{ id: UPSTREAM, paired: false, state: "qr" }] });
    const l = await linha();
    expect(l.status).toBe("WORKING");
    expect(l.wacalls_paired_at).not.toBeNull();
  });
});
