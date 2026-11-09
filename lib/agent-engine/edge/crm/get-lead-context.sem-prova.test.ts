/**
 * O MONTADOR DE CONTEXTO com o visitante do chat do site sem prova de posse
 * (migration 9949): o turno o atende como a um visitante novo.
 *
 * Quando a leitura do contato traz `sem_prova_desde` (o segredo mais recente de
 * visitante que chegou a uma ficha existente, na conversa do turno), o contexto
 * sai sem nome, telefone, e-mail e etiquetas da ficha, sem decisão da equipe,
 * sem proposta e sem desfecho de atendimento anterior; o histórico é pedido só a
 * partir do segredo; e o resultado leva a marca para o turno cortar o resto.
 * Os vetos (bloqueio, pessoal) ficam.
 *
 * Controle: sem a marca, o contexto é o de sempre.
 * O SQL contra o banco real está em `tests/invariants/lote1-site.test.ts`.
 */
import { describe, expect, it, vi } from "vitest";

import { getLeadContext } from "./get-lead-context";

const TENANT_ID = "f6000000-0000-4000-8000-0000000000c1";
const CONTACT_ID = "f6000000-0000-4000-8000-0000000000c2";
const CONV_ID = "f6000000-0000-4000-8000-0000000000c3";
const DESDE = new Date("2026-11-09T12:00:00.000Z");

function montarDb(semProvaDesde: Date | null) {
  const consultas: Array<{ sql: string; params: unknown[] }> = [];
  const db = {
    query: vi.fn(async (sql: string, params: unknown[]) => {
      consultas.push({ sql, params });
      if (sql.includes("from contacts")) {
        return {
          rows: [{
            name: "Dona da ficha", display_name: null, email: "dona@exemplo.com", phone_number: "+5511988887777",
            tags: ["vip"], is_blocked: false, is_personal: false, source: "whatsapp", consent: null,
            is_anonymized: false, sem_prova_desde: semProvaDesde,
          }],
        };
      }
      if (sql.includes("crm_lead_activities")) {
        return { rows: [{ type: "next_action_approved", payload: { next_action: "ligar amanhã" }, reason: null, performed_at: "2026-11-01T00:00:00Z" }] };
      }
      if (sql.includes("from messages")) return { rows: [] };
      if (sql.includes("from demandas")) return { rows: [{ desfecho: "ganha" }] };
      if (sql.includes("from crm_proposals")) {
        return { rows: [{ status: "recusada", total_cents: 90000, decision_reason: "caro", numero: 1, ano: 2026 }] };
      }
      throw new Error(`query não mockada: ${sql.slice(0, 60)}`);
    }),
  };
  return { db, consultas };
}

const INPUT = { tenantId: TENANT_ID, leadId: CONTACT_ID, conversationId: CONV_ID, fuso: "America/Sao_Paulo" };
const KNOBS = { historyLimit: 20, maxTokens: 4000 };

describe("getLeadContext com visitante do chat do site sem prova de posse", () => {
  it("nada da ficha entra, o histórico é pedido a partir do segredo e o resultado leva a marca", async () => {
    const { db, consultas } = montarDb(DESDE);
    const r = await getLeadContext(db as never, {} as never, INPUT, KNOBS);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.visitanteSemProva).toBe(true);
    expect(r.context.contact).toEqual({ name: null, phone: null, email: null, tags: [], is_blocked: false, is_personal: false });
    expect(r.context.last_human_decision).toBeNull();
    expect(r.context.last_proposal).toBeNull();
    expect(r.context.previous_service?.outcomes).toEqual([]);
    const historico = consultas.find((c) => c.sql.includes("from messages"))!;
    expect(historico.sql).toMatch(/messages\.created_at >= \$4/);
    expect(historico.params[3]).toBe(DESDE);
    // A leitura do contato pergunta pela conversa do turno.
    const contato = consultas.find((c) => c.sql.includes("from contacts"))!;
    expect(contato.sql).toMatch(/site_chat_visitors/);
    expect(contato.params[2]).toBe(CONV_ID);
  });

  it("o bloqueio da ficha continua chegando ao turno (é veto, não dado)", async () => {
    const { db } = montarDb(DESDE);
    db.query.mockImplementationOnce((async () => ({
      rows: [{
        name: "x", display_name: null, email: null, phone_number: null, tags: [], is_blocked: true,
        is_personal: true, source: null, consent: null, is_anonymized: false, sem_prova_desde: DESDE,
      }],
    })) as never);
    const r = await getLeadContext(db as never, {} as never, INPUT, KNOBS);
    expect(r.ok && r.context.contact.is_blocked && r.context.contact.is_personal).toBe(true);
  });

  it("controle: sem a marca, o contexto é o de sempre", async () => {
    const { db, consultas } = montarDb(null);
    const r = await getLeadContext(db as never, {} as never, INPUT, KNOBS);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.visitanteSemProva).toBeUndefined();
    expect(r.context.contact.name).toBe("Dona da ficha");
    expect(r.context.contact.email).toBe("dona@exemplo.com");
    expect(r.context.contact.tags).toEqual(["vip"]);
    expect(r.context.last_human_decision).not.toBeNull();
    expect(r.context.last_proposal).not.toBeNull();
    expect(r.context.previous_service?.outcomes).toEqual(["ganha"]);
    expect(consultas.find((c) => c.sql.includes("from messages"))!.params[3]).toBeNull();
  });
});
