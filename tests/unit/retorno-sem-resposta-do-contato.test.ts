/**
 * O agente marca no máximo 3 retornos seguidos sem resposta do contato.
 *
 * Cada retorno disparado vira um turno do agente, e dentro desse turno a
 * ferramenta de marcar retorno continua oferecida. Sem teto, o agente que não
 * recebe resposta marca o próximo, e o próximo. A régua vale para o agente (a
 * ferramenta nativa e a do catálogo MCP); a pessoa que marca pela tela não passa
 * por ela. A consulta contra o banco real está em `tests/invariants/lote5-ia.test.ts`.
 */
import type pg from "pg";
import { describe, expect, it, vi } from "vitest";

import { applyScheduleFollowup } from "@/lib/agent-engine/agent/schedule-followup";
import {
  agendaRetorno,
  LIMITE_DE_RETORNOS_SEM_RESPOSTA,
  type RetornoAgendado,
  type RetornoDb,
} from "@/lib/followup/retorno";
import { crmScheduleFollowup } from "@/lib/mcp/tools/retencao";
import type { McpContext } from "@/lib/mcp/types";

vi.mock("@/lib/audit", () => ({ audit: vi.fn().mockResolvedValue(undefined) }));

const AGORA = new Date("2026-08-04T12:00:00Z");
const JANELA = { minAheadMs: 300_000, maxAheadMs: 15_552_000_000, staggerWindowMs: 0 };
const DAQUI_A_DOIS_DIAS = "2026-08-06T13:00:00.000Z";

function retornoFake(): RetornoAgendado {
  return {
    id: "r-1",
    contactId: "c-1",
    quando: DAQUI_A_DOIS_DIAS,
    prometidoPara: DAQUI_A_DOIS_DIAS,
    situacao: "agendado",
    motivo: "m",
    promessa: "p",
    canceladoEm: null,
    motivoDoCancelamento: null,
  };
}

function dbCom(semResposta: number) {
  const inseridos: unknown[] = [];
  const db: RetornoDb = {
    buscaRetornoVivo: async () => null,
    insere: async (_o, input) => {
      inseridos.push(input);
      return retornoFake();
    },
    buscaPorId: async () => null,
    marcaCancelado: async () => false,
    lista: async () => [],
    contaRetornosSemResposta: async () => semResposta,
  };
  return { db, inseridos };
}

const ENTRADA = { motivo: "m", prometidoPara: DAQUI_A_DOIS_DIAS, promessa: "p" };
const IDS = { orgId: "org-1", contactId: "c-1" };

describe("agendaRetorno com o teto de retornos sem resposta", () => {
  it("o limite é 3", () => {
    expect(LIMITE_DE_RETORNOS_SEM_RESPOSTA).toBe(3);
  });

  it("com 3 retornos sem resposta, o quarto é recusado e nada é gravado", async () => {
    const { db, inseridos } = dbCom(3);
    const r = await agendaRetorno(db, { agora: AGORA, janela: JANELA, limiteSemResposta: 3 }, IDS, ENTRADA);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.codigo).toBe("limite_de_retornos_sem_resposta");
    expect(inseridos).toHaveLength(0);
  });

  it("com 2 retornos sem resposta, o terceiro passa", async () => {
    const { db, inseridos } = dbCom(2);
    const r = await agendaRetorno(db, { agora: AGORA, janela: JANELA, limiteSemResposta: 3 }, IDS, ENTRADA);
    expect(r.ok).toBe(true);
    expect(inseridos).toHaveLength(1);
  });

  it("sem teto (quem marca é a pessoa), a contagem não decide", async () => {
    const { db, inseridos } = dbCom(50);
    const r = await agendaRetorno(db, { agora: AGORA, janela: JANELA }, IDS, ENTRADA);
    expect(r.ok).toBe(true);
    expect(inseridos).toHaveLength(1);
  });
});

describe("ferramenta nativa do agente (schedule_followup)", () => {
  function pool(semResposta: number) {
    let inserts = 0;
    const db = {
      async query(sql: string) {
        if (/insert into cron_jobs/i.test(sql)) {
          inserts += 1;
          return { rows: [{ id: "cron-novo", next_run_at: new Date(DAQUI_A_DOIS_DIAS) }] };
        }
        if (/count\(\*\)/i.test(sql)) return { rows: [{ n: semResposta }] };
        return { rows: [] };
      },
    } as unknown as pg.Pool;
    return { db, get inserts() { return inserts; } };
  }
  const CFG = { clock: () => AGORA, knobs: JANELA };
  const VALID = { reason: "r", promised_at: DAQUI_A_DOIS_DIAS, promise: "p", context_snapshot: null };

  it("contato que não respondeu aos 3 últimos: recusa que volta ao modelo, sem gravar", async () => {
    const p = pool(3);
    const res = await applyScheduleFollowup(p.db, CFG, { tenantId: "org-1", leadId: "c-1" }, VALID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("too_many_without_reply");
      expect(res.error.message).toMatch(/não agende outro/);
    }
    expect(p.inserts).toBe(0);
  });
});

describe("ferramenta do catálogo MCP (crm_schedule_followup)", () => {
  const LEAD = "aaaaaaaa-2222-4222-8222-222222222222";
  const CONTATO = "aaaaaaaa-3333-4333-8333-333333333333";

  function supabaseCom(semResposta: number) {
    const inserts: string[] = [];
    const from = (table: string) => {
      let head = false;
      let op = "select";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const chain: any = {
        select: (_c: string, opts?: { head?: boolean }) => {
          head = Boolean(opts?.head);
          return chain;
        },
        insert: () => {
          inserts.push(table);
          op = "insert";
          return chain;
        },
        update: () => chain,
        eq: () => chain,
        in: () => chain,
        is: () => chain,
        gt: () => chain,
        lt: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: () =>
          Promise.resolve(
            table === "crm_leads"
              ? { data: { id: LEAD, contact_id: CONTATO, status: "open" }, error: null }
              : { data: null, error: null },
          ),
        single: () =>
          Promise.resolve(
            table === "cron_jobs" && op === "insert"
              ? {
                  data: {
                    id: "r-novo",
                    contact_id: CONTATO,
                    next_run_at: DAQUI_A_DOIS_DIAS,
                    enabled: true,
                    payload: {},
                    cancelled_at: null,
                    cancel_reason: null,
                  },
                  error: null,
                }
              : { data: { id: "x" }, error: null },
          ),
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve(
            table === "cron_jobs" && head ? { count: semResposta, error: null } : { data: [], error: null },
          ).then(res),
      };
      return chain;
    };
    const supabase = {
      from,
      rpc: (fn: string) =>
        Promise.resolve(
          fn === "fn_service_begin"
            ? {
                data: {
                  organization_id: "org-1",
                  contact_id: CONTATO,
                  conversation_id: "conv-1",
                  service_revision: 1,
                  demanda_id: null,
                  demanda_revision: null,
                  status: "open",
                  demanda_fechada_em: null,
                },
                error: null,
              }
            : { data: null, error: null },
        ),
    };
    return { supabase, inserts };
  }

  function ctx(actor: McpContext["actor"], supabase: unknown): McpContext {
    return {
      organizationId: "org-1",
      role: "agent",
      actor,
      apiTokenId: "tok",
      requestId: "req-1",
      supabase,
    } as unknown as McpContext;
  }

  const ENTRADA_MCP = {
    lead_id: LEAD,
    contact_id: undefined,
    promised_at: undefined,
    in_hours: 48,
    reason: "reconfirmar",
    promise: "volto",
    context: undefined,
  };

  it("agente: o quarto retorno sem resposta é recusado com ensino", async () => {
    const { supabase, inserts } = supabaseCom(3);
    const res = (await crmScheduleFollowup.handler(
      ENTRADA_MCP,
      ctx({ type: "ai_agent", id: "run-1", agent_id: "ag-1", role: "agent" }, supabase),
    )) as { agendado: boolean; motivo: string };
    expect(res.agendado).toBe(false);
    expect(res.motivo).toBe("limite_de_retornos_sem_resposta");
    expect(inserts).not.toContain("cron_jobs");
  });

  it("pessoa: a mesma contagem não impede marcar o retorno", async () => {
    const { supabase, inserts } = supabaseCom(3);
    const res = (await crmScheduleFollowup.handler(
      ENTRADA_MCP,
      ctx({ type: "user", id: "user-1" }, supabase),
    )) as { agendado: boolean };
    expect(res.agendado).toBe(true);
    expect(inserts).toContain("cron_jobs");
  });
});
