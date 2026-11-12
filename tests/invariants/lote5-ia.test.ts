/**
 * Lote 5, frente ia: a contagem de retornos seguidos sem resposta do contato,
 * contra o Postgres real e pelo caminho de produção (`applyScheduleFollowup`,
 * a mesma função que o motor do agente chama num turno).
 *
 * O que só o banco prova: que a consulta de `criaRetornoDbPg` conta os retornos
 * marcados DEPOIS da última mensagem recebida do contato, que cancelado não
 * conta, e que a mensagem nova do contato zera a contagem. O teste da regra,
 * sem banco, está em `tests/unit/retorno-sem-resposta-do-contato.test.ts`.
 */
import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyScheduleFollowup } from "@/lib/agent-engine/agent/schedule-followup";

import { seedGov, sql, GOV_ORG, GOV_SESSION } from "./gov-helpers";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});

beforeAll(() => seedGov());
afterAll(async () => {
  await pool.end();
});

const JANELA = { minAheadMs: 300_000, maxAheadMs: 15_552_000_000, staggerWindowMs: 0 };

/** Um contato novo, com uma conversa, sem retorno nenhum. */
function contatoNovo(): { contato: string; conversa: string } {
  const contato = randomUUID();
  const conversa = randomUUID();
  sql(`
    insert into contacts (id, organization_id, display_name) values ('${contato}', '${GOV_ORG}', 'Sonda lote5 ia');
    insert into conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${conversa}', '${GOV_ORG}', '${contato}', '${GOV_SESSION}', 'open');
  `);
  return { contato, conversa };
}

/** Um retorno que JÁ disparou (one-shot desligado), marcado há `minutos`. */
function retornoDisparado(org: string, contato: string, minutos: number, cancelado = false): void {
  sql(`
    insert into cron_jobs (organization_id, contact_id, kind, job_kind, payload, next_run_at, enabled, created_at, cancelled_at)
    values ('${org}', '${contato}', 'at', 'followup_turn', '{}'::jsonb,
            now() - make_interval(mins => ${minutos}) + interval '1 minute', false,
            now() - make_interval(mins => ${minutos}),
            ${cancelado ? "now()" : "null"});
  `);
}

function mensagemRecebida(contato: string, conversa: string, minutos: number): void {
  sql(`
    insert into messages (organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, sent_via, body, sent_at)
    values ('${GOV_ORG}', '${conversa}', '${GOV_SESSION}', '${contato}', 'text', 'inbound', 'delivered',
            'external_device', 'oi', now() - make_interval(mins => ${minutos}));
  `);
}

function retornosVivos(contato: string): number {
  return Number(
    sql(`select count(*) from cron_jobs where contact_id = '${contato}' and enabled = true;`),
  );
}

function agenda(contato: string) {
  const agora = new Date();
  return applyScheduleFollowup(
    pool,
    { clock: () => agora, knobs: JANELA },
    { tenantId: GOV_ORG, leadId: contato },
    {
      reason: "reconfirmar",
      promised_at: new Date(agora.getTime() + 2 * 86_400_000).toISOString(),
      promise: "volto depois de amanhã",
      context_snapshot: null,
    },
  );
}

describe("retornos seguidos sem resposta do contato (no banco)", () => {
  it("três retornos disparados sem resposta: o quarto é recusado e nada é gravado", async () => {
    const { contato } = contatoNovo();
    retornoDisparado(GOV_ORG, contato, 300);
    retornoDisparado(GOV_ORG, contato, 200);
    retornoDisparado(GOV_ORG, contato, 100);

    const r = await agenda(contato);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("too_many_without_reply");
    expect(retornosVivos(contato)).toBe(0);
  });

  it("controle: com dois disparados, o terceiro é marcado", async () => {
    const { contato } = contatoNovo();
    retornoDisparado(GOV_ORG, contato, 200);
    retornoDisparado(GOV_ORG, contato, 100);

    const r = await agenda(contato);
    expect(r.ok).toBe(true);
    expect(retornosVivos(contato)).toBe(1);
  });

  it("retorno cancelado não conta: não saiu", async () => {
    const { contato } = contatoNovo();
    retornoDisparado(GOV_ORG, contato, 300);
    retornoDisparado(GOV_ORG, contato, 200);
    retornoDisparado(GOV_ORG, contato, 100, true);

    const r = await agenda(contato);
    expect(r.ok).toBe(true);
  });

  it("a mensagem do contato depois dos retornos zera a contagem", async () => {
    const { contato, conversa } = contatoNovo();
    retornoDisparado(GOV_ORG, contato, 300);
    retornoDisparado(GOV_ORG, contato, 200);
    retornoDisparado(GOV_ORG, contato, 100);
    mensagemRecebida(contato, conversa, 50);

    const r = await agenda(contato);
    expect(r.ok).toBe(true);
  });

  it("a mensagem ANTES dos retornos não zera nada", async () => {
    const { contato, conversa } = contatoNovo();
    mensagemRecebida(contato, conversa, 400);
    retornoDisparado(GOV_ORG, contato, 300);
    retornoDisparado(GOV_ORG, contato, 200);
    retornoDisparado(GOV_ORG, contato, 100);

    const r = await agenda(contato);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("too_many_without_reply");
  });
});
