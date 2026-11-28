import { beforeEach, describe, expect, it, vi } from "vitest";

const { consultas, fila, passagem } = vi.hoisted(() => ({
  consultas: [] as Array<{ sql: string; params: unknown[] }>,
  fila: { respostas: [] as Array<{ rows: unknown[] }> },
  passagem: vi.fn(async (..._args: unknown[]) => undefined),
}));
vi.mock("@/lib/agent-engine/db/request-pool", () => ({
  getRequestPool: () => ({
    query: vi.fn(async (sql: string, params: unknown[]) => {
      consultas.push({ sql, params });
      return fila.respostas.shift() ?? { rows: [] };
    }),
  }),
}));
vi.mock("@/lib/agent-engine/agent/human-handoff", () => ({ performHumanHandoff: passagem }));
vi.mock("@/lib/agent-engine/agent/inbound-turn", () => ({
  latestCheckpoint: vi.fn(async () => null),
}));
vi.mock("@/lib/automation/actions", () => ({ registerAction: vi.fn() }));

import { executePassarParaEquipe } from "./passar-para-equipe";

const ORG = "33333333-0000-4000-8000-000000000001";
const CONTATO = "33333333-0000-4000-8000-000000000002";
const ctx = (contexto: Record<string, unknown>) =>
  ({ organizationId: ORG, ruleName: "Catarina H", context: contexto }) as unknown as Parameters<
    typeof executePassarParaEquipe
  >[0];

describe("ação passar para a equipe", () => {
  beforeEach(() => {
    consultas.length = 0;
    fila.respostas = [];
    passagem.mockClear();
  });

  it("passa a conversa aberta do contato, com o motivo de etapa e sem aviso", async () => {
    fila.respostas = [{ rows: [{ force_human: false }] }, { rows: [{ id: "conv-1" }] }];
    const r = await executePassarParaEquipe(ctx({ lead: { contact_id: CONTATO } }));
    expect(r).toMatchObject({ status: "success", detail: { conversation_id: "conv-1" } });
    expect(passagem).toHaveBeenCalledTimes(1);
    const [, ids, opts] = passagem.mock.calls[0] as unknown as [
      unknown,
      Record<string, string>,
      Record<string, unknown>,
    ];
    expect(ids).toEqual({ tenantId: ORG, leadId: CONTATO, conversationId: "conv-1" });
    expect(opts).toMatchObject({ reason: "critical_stage" });
    expect(opts.avisoAoLead).toMatchObject({ avisado: false });
    expect(consultas.every((c) => c.params[0] === ORG)).toBe(true);
  });

  it("contato já com a equipe ou sem conversa: pula sem passar", async () => {
    fila.respostas = [{ rows: [{ force_human: true }] }];
    expect(await executePassarParaEquipe(ctx({ contact: { id: CONTATO } }))).toMatchObject({
      status: "skipped",
      detail: { reason: "ja_com_a_equipe" },
    });
    fila.respostas = [{ rows: [{ force_human: false }] }, { rows: [] }];
    expect(await executePassarParaEquipe(ctx({ contact: { id: CONTATO } }))).toMatchObject({
      status: "skipped",
      detail: { reason: "sem_conversa" },
    });
    expect(await executePassarParaEquipe(ctx({}))).toMatchObject({
      status: "skipped",
      detail: { reason: "no_contact" },
    });
    expect(passagem).not.toHaveBeenCalled();
  });
});
