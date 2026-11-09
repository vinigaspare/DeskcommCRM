import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";

import type * as InboundTurn from "@/lib/agent-engine/agent/inbound-turn";
import type * as Providers from "@/lib/agent-engine/edge/llm/providers";
import type * as Queue from "@/lib/agent-engine/queue/queue";
import type * as ObsLogger from "@/lib/agent-engine/obs/logger";

/**
 * CHAT DO SITE SEM PROVA DE POSSE (migration 9949): A MEMÓRIA NÃO VAI NOS DOIS SENTIDOS.
 *
 * O visitante que chegou a uma ficha existente sem provar que é dela é atendido
 * como visitante novo: o turno não lê a memória da ficha, e também não escreve
 * nela. Aqui roda o handler REAL do turno (modelo fake, canal que captura) e se
 * mede no banco o que sobrou do fechamento: nenhum checkpoint gravado para o
 * contato e nenhum turno do Operador enfileirado.
 *
 * Controle: a mesma conversa com o visitante que criou a própria ficha grava o
 * checkpoint e enfileira o Operador, como sempre. Sem o controle, um turno que
 * quebrasse antes do fechamento passaria pelo caso de cima.
 *
 * Harness de `o-turno-diz-ao-modelo-que-dia-e-hoje.test.ts`, com agente publicado
 * e Operador ligado como em `turno-mudo-pede-uma-correcao.test.ts`. Ids `f6000000`.
 */

const container = process.env.TEST_DB_CONTAINER;
if (!container) {
  throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:db` (scripts/test-db.sh)");
}

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://placeholder.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "placeholder-anon";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "placeholder-service";

const PORT = Number(process.env.TEST_DB_PORT ?? 54329);
const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`,
  max: 2,
});

const id = (n: number) => `f6000000-0000-4000-8000-${String(900 + n).padStart(12, "0")}`;
const ORG = id(1);
const SESSION = id(2);
const AGENT = id(3);
const VERSION = id(4);

/** Sexta, 14:30 em São Paulo: dentro da janela anti-ban. */
const INSTANTE = new Date("2026-09-04T17:30:00Z");

type Modules = {
  createInboundTurnHandler: typeof InboundTurn.createInboundTurnHandler;
  queue: typeof Queue;
  createLogger: typeof ObsLogger.createLogger;
  createFakeRegistry: typeof Providers.createFakeRegistry;
};
let m: Modules;
let enviados: Array<{ body: string }> = [];

const CHECKPOINT = JSON.stringify({ commitments: [], objections: [], next_action: null, rolling_summary: "turno de teste" });
const USO = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function modelo() {
  let mandou = false;
  return async () => {
    if (!mandou) {
      mandou = true;
      return {
        content: [
          { type: "tool-call" as const, toolCallId: "c1", toolName: "send_message", input: JSON.stringify({ body: "oi, posso ajudar" }) },
        ],
        finishReason: { unified: "tool-calls" as const, raw: undefined },
        usage: USO,
        warnings: [],
      };
    }
    return {
      content: [{ type: "text" as const, text: CHECKPOINT }],
      finishReason: { unified: "stop" as const, raw: undefined },
      usage: USO,
      warnings: [],
    };
  };
}

function handler() {
  return m.createInboundTurnHandler({
    crmCfg: { supabase: {} as never },
    llmCfg: { anthropicApiKey: "fake" } as never,
    knobs: {
      historyLimit: 10,
      maxContextTokens: 1000,
      notesIndexMaxTokens: 500,
      maxSteps: 12,
      queuedRetryDelayMs: 1000,
      breaker: {
        exactFailureWarn: 2,
        exactFailureBlock: 5,
        sameToolFailureWarn: 3,
        sameToolFailureHalt: 8,
        noProgressWarn: 3,
        noProgressBlock: 5,
      },
    },
    log: m.createLogger(),
    registry: m.createFakeRegistry(modelo() as never),
    channel: () =>
      ({
        channel: "captura",
        send: async (i: { body: string }) => {
          enviados.push(i);
          return { kind: "sent" as const, idempotencyKey: `k${enviados.length}`, messageId: `m${enviados.length}` };
        },
        sessionHealth: async () => ({ healthy: true, status: "WORKING" }),
        capabilities: () => ({ freeform: true, media: true, audio: true }),
        costPerMessage: () => ({ currency: "BRL", cents: 0 }),
      }) as never,
    clock: () => INSTANTE,
    sleep: async () => {},
  });
}

/** Uma conversa com visitante do chat do site e uma mensagem dele depois do segredo; roda o turno. */
async function turnoDoVisitante(base: number, fichaExistente: boolean) {
  const contato = id(base);
  const conversa = id(base + 1);
  const mensagem = id(base + 2);
  await pool.query(
    `insert into contacts (id, organization_id, name, phone_number) values ($1, $2, 'Dona da Ficha', $3)`,
    [contato, ORG, `+55119000${base}`],
  );
  await pool.query(
    `insert into conversations (id, organization_id, contact_id, channel_session_id, status, is_group)
     values ($1, $2, $3, $4, 'ai_handling', false)`,
    [conversa, ORG, contato, SESSION],
  );
  await pool.query(
    `insert into site_chat_visitors (organization_id, channel_session_id, contact_id, conversation_id, token_hash, ficha_existente, created_at)
     values ($1, $2, $3, $4, $5, $6, now() - interval '1 hour')`,
    [ORG, SESSION, contato, conversa, `lote1-site-turno-${base}`, fichaExistente],
  );
  await pool.query(
    `insert into messages (id, organization_id, conversation_id, channel_session_id, contact_id,
       type, direction, status, body, sent_via, sent_at, created_at)
     values ($1, $2, $3, $4, $5, 'text', 'inbound', 'delivered', 'oi, quero saber o preço', 'external_device', now(), now())`,
    [mensagem, ORG, conversa, SESSION, contato],
  );

  await pool.query("update job_queue set status = 'done' where organization_id = $1 and status = 'pending'", [ORG]);
  const { job } = await m.queue.enqueueJob(pool, ORG, {
    kind: "inbound_turn",
    leadId: contato,
    payload: {
      conversation_id: conversa,
      contact_id: contato,
      channel_session_id: SESSION,
      inbound_message_id: mensagem,
      crm_event_id: id(base + 3),
    },
    maxAttempts: 1,
  });
  const [claimed] = await m.queue.claimJobs(pool, { workerId: "lote1-site", maxConcurrency: 1 });
  expect(claimed?.id).toBe(job.id);
  await handler()(claimed!, pool, { workerId: "lote1-site" });
  await m.queue.completeJob(pool, claimed!.id, "lote1-site");

  const { rows: checkpoints } = await pool.query(
    "select count(*)::int as n from lead_checkpoints where organization_id = $1 and contact_id = $2",
    [ORG, contato],
  );
  const { rows: operador } = await pool.query(
    "select count(*)::int as n from job_queue where organization_id = $1 and contact_id = $2 and kind = 'operator_turn'",
    [ORG, contato],
  );
  return { checkpoints: checkpoints[0].n as number, operador: operador[0].n as number };
}

beforeAll(async () => {
  m = {
    createInboundTurnHandler: (await import("@/lib/agent-engine/agent/inbound-turn")).createInboundTurnHandler,
    queue: await import("@/lib/agent-engine/queue/queue"),
    createLogger: (await import("@/lib/agent-engine/obs/logger")).createLogger,
    createFakeRegistry: (await import("@/lib/agent-engine/edge/llm/providers")).createFakeRegistry,
  };
  await pool.query(
    `insert into organizations (id, slug, legal_name, display_name)
     values ($1, 'lote1-site-turno', 'Lote 1 Site Turno', 'Lote 1 Site Turno') on conflict (id) do nothing`,
    [ORG],
  );
  await pool.query(
    `insert into channel_sessions (id, organization_id, waha_session_name, status, webhook_secret_encrypted)
     values ($1, $2, 'lote1-site-turno-session', 'WORKING', '\\x00'::bytea) on conflict (id) do nothing`,
    [SESSION, ORG],
  );
  await pool.query(
    `insert into ai_agents (id, organization_id, name, system_prompt)
     values ($1, $2, 'Agente do site', 'system') on conflict (id) do nothing`,
    [AGENT, ORG],
  );
  await pool.query(
    `insert into ai_agent_versions
       (id, organization_id, agent_id, version_number, system_prompt, provider, model,
        channel_session_id, status, operator_enabled)
     values ($1, $2, $3, 1, 'system', 'anthropic', 'claude-sonnet-4-6', $4, 'published', true)
     on conflict (id) do nothing`,
    [VERSION, ORG, AGENT, SESSION],
  );
  await pool.query(`update ai_agents set published_version_id = $1 where id = $2`, [VERSION, AGENT]);
  await pool.query(
    `with v as (
       insert into playbook_versions (organization_id, layer, content)
       select null, 'platform', E'## Identidade\\nAssistente de teste.'
       where not exists (select 1 from playbook_pointers where organization_id is null and layer = 'platform')
       returning id)
     insert into playbook_pointers (organization_id, layer, version_id)
     select null, 'platform', id from v`,
  );
});

beforeEach(() => {
  enviados = [];
});

describe("o turno do visitante sem prova não escreve na memória da ficha", () => {
  it("responde, mas não grava checkpoint nem enfileira o Operador", async () => {
    const r = await turnoDoVisitante(100, true);
    expect(enviados).toHaveLength(1);
    expect(r).toEqual({ checkpoints: 0, operador: 0 });
  });

  it("controle: o visitante que criou a própria ficha grava o checkpoint e enfileira o Operador", async () => {
    const r = await turnoDoVisitante(200, false);
    expect(enviados).toHaveLength(1);
    expect(r).toEqual({ checkpoints: 1, operador: 1 });
  });
});
