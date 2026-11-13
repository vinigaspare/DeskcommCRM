// @vitest-environment node
/**
 * O MESMO EVENTO DRENADO DE NOVO NÃO REPETE A REGRA.
 *
 * O motor reserva a chave (regra, evento) em `automation_rule_event_claims`
 * antes de executar as ações. Na segunda passagem do mesmo evento a reserva já
 * existe, e a regra é pulada sem executar nem gravar run. Outro evento, mesma
 * regra: roda. Evento adiado (pré-checagem de adiamento) não consome a reserva.
 *
 * O banco é um dublê com a chave única de verdade: o `upsert` com
 * `ignoreDuplicates` devolve `null` quando a chave já está tomada.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

import { registerAction } from "@/lib/automation/actions";
import { runAutomationForEvent } from "@/lib/automation/engine";
import type { EventRow } from "@/lib/event-log/dispatcher";

const ORG = "fb640000-0000-4000-8000-000000000101";
const LEAD = "fb640000-0000-4000-8000-000000000102";
const REGRA = "fb640000-0000-4000-8000-000000000103";

const execucoes: string[] = [];
let adiarAte: string | null = null;
registerAction({
  type: "call_webhook",
  async postponeUntil() {
    return adiarAte;
  },
  async execute(ctx) {
    execucoes.push(String(ctx.event.id));
    return { type: "call_webhook", status: "success" };
  },
});

type Linha = Record<string, unknown>;

function bancoFalso(tabelas: Record<string, Linha[]>, opcoes: { reservaFalha?: boolean } = {}) {
  const runs: Linha[] = [];
  function consulta(tabela: string) {
    const filtros: Array<[string, unknown]> = [];
    let reserva: Linha | null = null;
    const linhas = () =>
      (tabelas[tabela] ?? []).filter((l) => filtros.every(([c, v]) => l[c] === v));
    const q = {
      select: () => q,
      insert: (l: Linha) => {
        if (tabela === "automation_rule_runs") runs.push(l);
        return q;
      },
      update: () => q,
      order: () => q,
      limit: () => q,
      upsert: (l: Linha) => ((reserva = l), q),
      eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
      maybeSingle: async () => {
        if (reserva) {
          if (opcoes.reservaFalha) return { data: null, error: { message: "banco fora do ar" } };
          const chaves = (tabelas[tabela] ??= []);
          const tomada = chaves.some(
            (c) =>
              c.organization_id === reserva!.organization_id &&
              c.rule_id === reserva!.rule_id &&
              c.event_id === reserva!.event_id,
          );
          if (tomada) return { data: null, error: null };
          chaves.push(reserva);
          return { data: { id: `claim-${chaves.length}` }, error: null };
        }
        return { data: linhas()[0] ?? { id: "run-1" }, error: null };
      },
      then: (ok: (r: { data: Linha[]; error: null }) => unknown) =>
        Promise.resolve({ data: linhas(), error: null }).then(ok),
    };
    return q;
  }
  return { cliente: { from: consulta } as unknown as SupabaseClient, runs, tabelas };
}

function mundo(opcoes: { reservaFalha?: boolean } = {}) {
  return bancoFalso(
    {
      crm_leads: [{ id: LEAD, organization_id: ORG, contact_id: null, source_metadata: {} }],
      automation_rules: [
        {
          id: REGRA,
          organization_id: ORG,
          trigger_event: "lead.created",
          is_active: true,
          name: "Regra",
          conditions: [],
          actions: [{ type: "call_webhook", config: { url: "https://exemplo.test/hook" } }],
          trigger_config: {},
        },
      ],
    },
    opcoes,
  );
}

function evento(id: string): EventRow {
  return {
    id,
    organization_id: ORG,
    event_type: "lead.created",
    entity_kind: "crm_lead",
    entity_id: LEAD,
    payload: { lead_id: LEAD },
    metadata: {},
    consumed_by: [],
    attempts: 0,
  };
}

beforeEach(() => {
  execucoes.length = 0;
  adiarAte = null;
});

describe("reserva da regra por evento", () => {
  it("⭐ o mesmo evento na segunda passagem não executa a regra nem grava outro run", async () => {
    const m = mundo();
    await runAutomationForEvent(m.cliente, evento("fb640000-0000-4000-8000-0000000001e1"));
    const segunda = await runAutomationForEvent(
      m.cliente,
      evento("fb640000-0000-4000-8000-0000000001e1"),
    );
    expect(segunda.status).toBe("ok");
    expect(execucoes).toEqual(["fb640000-0000-4000-8000-0000000001e1"]);
    expect(m.runs).toHaveLength(1);
  });

  it("CONTROLE: outro evento, mesma regra, executa", async () => {
    const m = mundo();
    await runAutomationForEvent(m.cliente, evento("fb640000-0000-4000-8000-0000000001e1"));
    await runAutomationForEvent(m.cliente, evento("fb640000-0000-4000-8000-0000000001e2"));
    expect(execucoes).toHaveLength(2);
  });

  it("⭐ evento adiado não consome a reserva: quando a janela abre, a regra roda", async () => {
    const m = mundo();
    adiarAte = "2026-11-14T10:00:00.000Z";
    const adiado = await runAutomationForEvent(
      m.cliente,
      evento("fb640000-0000-4000-8000-0000000001e3"),
    );
    expect(adiado.status).toBe("retry");
    expect(m.tabelas.automation_rule_event_claims ?? []).toHaveLength(0);
    adiarAte = null;
    await runAutomationForEvent(m.cliente, evento("fb640000-0000-4000-8000-0000000001e3"));
    expect(execucoes).toEqual(["fb640000-0000-4000-8000-0000000001e3"]);
  });

  it("erro ao reservar que não é a chave tomada: a regra segue (fail-open)", async () => {
    const m = mundo({ reservaFalha: true });
    await runAutomationForEvent(m.cliente, evento("fb640000-0000-4000-8000-0000000001e4"));
    expect(execucoes).toHaveLength(1);
  });
});
