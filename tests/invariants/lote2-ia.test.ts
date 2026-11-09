import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

import {
  CODIGO_DO_LIMITE_DE_TURNOS,
  conferirLimiteDeTurnos,
  LimiteDeTurnosDoContatoError,
} from "@/lib/agent-engine/agent/limite-de-turnos";

/**
 * Teto de turnos de IA por contato, contra o Postgres com o baseline aplicado
 * (migration 9953): a contagem real em `agent_turn_traces`, o knob da empresa em
 * `ai_budgets` e o motivo novo da passagem. Ids `fa000000`.
 */

const container = process.env.TEST_DB_CONTAINER;
if (!container) {
  throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:db` (scripts/test-db.sh)");
}

const PORT = Number(process.env.TEST_DB_PORT ?? 54329);
const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`,
  max: 2,
});

const id = (n: number) => `fa000000-0000-4000-8000-${String(900 + n).padStart(12, "0")}`;
const ORG = id(1);
const ORG_B = id(2);
const CONTATO = id(3);
const OUTRO_CONTATO = id(4);
const CONTATO_DA_B = id(5);
const JOB_CORRENTE = id(6);

const log = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;

/** Grava `n` turnos do contato, com o estado e a idade pedidos. */
async function turnos(
  org: string,
  contato: string,
  n: number,
  opcoes: { status?: string; horasAtras?: number; errorCode?: string | null } = {},
) {
  await pool.query(
    `insert into agent_turn_traces (organization_id, job_id, contact_id, status, error_code, created_at)
     select $1, gen_random_uuid(), $2, $3, $4, now() - make_interval(hours => $5)
       from generate_series(1, $6)`,
    [org, contato, opcoes.status ?? "completed", opcoes.errorCode ?? null, opcoes.horasAtras ?? 1, n],
  );
}

async function limpar() {
  await pool.query(`delete from agent_turn_traces where organization_id in ($1, $2)`, [ORG, ORG_B]);
  await pool.query(`delete from ai_budgets where organization_id in ($1, $2)`, [ORG, ORG_B]);
}

function conferir(org: string, contato: string) {
  return conferirLimiteDeTurnos(pool, { tenantId: org, leadId: contato, jobId: JOB_CORRENTE }, log);
}

beforeAll(async () => {
  for (const [org, slug] of [
    [ORG, "fa-lote2-ia"],
    [ORG_B, "fa-lote2-ia-b"],
  ] as const) {
    await pool.query(
      `insert into organizations (id, slug, legal_name, display_name)
       values ($1, $2, 'Lote 2 IA', 'Lote 2 IA') on conflict (id) do nothing`,
      [org, slug],
    );
  }
  for (const [contato, org, fone] of [
    [CONTATO, ORG, "+5511900009031"],
    [OUTRO_CONTATO, ORG, "+5511900009032"],
    [CONTATO_DA_B, ORG_B, "+5511900009033"],
  ] as const) {
    await pool.query(
      `insert into contacts (id, organization_id, name, phone_number) values ($1, $2, 'Contato de teste', $3)
       on conflict (id) do nothing`,
      [contato, org, fone],
    );
  }
});

afterAll(async () => {
  await limpar();
  await pool.end();
});

describe("teto de turnos de IA por contato (60 em 24 horas por padrão)", () => {
  it("59 turnos nas últimas 24 horas: segue; o 60º recusa", async () => {
    await limpar();
    await turnos(ORG, CONTATO, 59);
    await expect(conferir(ORG, CONTATO)).resolves.toBeUndefined();
    await turnos(ORG, CONTATO, 1);
    await expect(conferir(ORG, CONTATO)).rejects.toBeInstanceOf(LimiteDeTurnosDoContatoError);
  });

  it("a conta é por contato e por empresa: o vizinho e a outra empresa não pagam pelo turno de ninguém", async () => {
    await limpar();
    await turnos(ORG, CONTATO, 60);
    await turnos(ORG_B, CONTATO_DA_B, 3);
    await expect(conferir(ORG, OUTRO_CONTATO)).resolves.toBeUndefined();
    await expect(conferir(ORG_B, CONTATO_DA_B)).resolves.toBeUndefined();
    // O contato de uma empresa consultado pela outra não conta nada.
    await expect(conferir(ORG_B, CONTATO)).resolves.toBeUndefined();
  });

  it("fora das 24 horas, devolvido à fila (aborted) e recusado pelo próprio teto não contam", async () => {
    await limpar();
    await turnos(ORG, CONTATO, 59);
    await turnos(ORG, CONTATO, 30, { horasAtras: 25 });
    await turnos(ORG, CONTATO, 30, { status: "aborted" });
    await turnos(ORG, CONTATO, 30, { status: "failed", errorCode: CODIGO_DO_LIMITE_DE_TURNOS });
    await expect(conferir(ORG, CONTATO)).resolves.toBeUndefined();
    // Turno que falhou por outro motivo gastou: conta.
    await turnos(ORG, CONTATO, 1, { status: "failed", errorCode: "provedor_fora" });
    await expect(conferir(ORG, CONTATO)).rejects.toBeInstanceOf(LimiteDeTurnosDoContatoError);
  });

  it("o teto que a empresa grava em ai_budgets substitui o padrão", async () => {
    await limpar();
    await turnos(ORG, CONTATO, 60);
    await pool.query(
      `insert into ai_budgets (organization_id, max_ai_turns_per_contact_day) values ($1, 100)`,
      [ORG],
    );
    await expect(conferir(ORG, CONTATO)).resolves.toBeUndefined();
    await pool.query(`update ai_budgets set max_ai_turns_per_contact_day = 10 where organization_id = $1`, [ORG]);
    await expect(conferir(ORG, OUTRO_CONTATO)).resolves.toBeUndefined();
    await expect(conferir(ORG, CONTATO)).rejects.toMatchObject({ limite: 10 });
  });

  it("a coluna nasce 60 e o banco recusa teto fora de 1 a 10000", async () => {
    await limpar();
    const { rows } = await pool.query<{ max: number }>(
      `insert into ai_budgets (organization_id) values ($1) returning max_ai_turns_per_contact_day as max`,
      [ORG],
    );
    expect(rows[0]!.max).toBe(60);
    await expect(
      pool.query(`update ai_budgets set max_ai_turns_per_contact_day = 0 where organization_id = $1`, [ORG]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("a passagem para a equipe aceita o motivo `limite_de_turnos`", async () => {
    const { rows } = await pool.query<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint
        where conname = 'passagens_de_atendimento_motivo_codigo_check'`,
    );
    expect(rows[0]!.def).toContain("limite_de_turnos");
  });

  it("a contagem por contato tem índice próprio", async () => {
    const { rows } = await pool.query<{ n: number }>(
      `select count(*)::int as n from pg_indexes
        where schemaname = 'public' and indexname = 'agent_turn_traces_contato_created_idx'`,
    );
    expect(rows[0]!.n).toBe(1);
  });
});
