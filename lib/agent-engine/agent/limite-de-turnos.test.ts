/**
 * Teto de turnos de IA por contato (60 em 24 horas por padrão): a leitura, a
 * decisão e o caminho até a equipe, sem banco (a contagem real com Postgres
 * mora em `tests/invariants/lote2-ia.test.ts`).
 */
import { describe, expect, it, vi } from "vitest";

import {
  comHandoffSeOrcamentoAcabar,
  HANDOFF_REASON_LIMITE_DE_TURNOS,
  RESUMO_DO_HANDOFF_POR_LIMITE_DE_TURNOS,
  TITULO_DO_HANDOFF_POR_LIMITE_DE_TURNOS,
} from "./inbound-turn";
import {
  CODIGO_DO_LIMITE_DE_TURNOS,
  conferirLimiteDeTurnos,
  LIMITE_PADRAO_DE_TURNOS_POR_CONTATO_POR_DIA,
  LimiteDeTurnosDoContatoError,
  limiteEmVigor,
} from "./limite-de-turnos";
import { montarBriefingDaPassagem } from "@/lib/escalacao/briefing-da-passagem";

const ORG = "fa000000-0000-4000-8000-000000000001";
const LEAD = "fa000000-0000-4000-8000-000000000002";
const CONVERSA = "fa000000-0000-4000-8000-000000000003";
const JOB = "fa000000-0000-4000-8000-000000000004";

function log() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never;
}

function poolQueResponde(linha: { limite: number | null; turnos: number }) {
  const query = vi.fn(async () => ({ rows: [linha], rowCount: 1 }));
  return { pool: { query } as never, query };
}

describe("limiteEmVigor", () => {
  it("o padrão é 60 quando a empresa não escolheu (ou o valor não serve)", () => {
    expect(LIMITE_PADRAO_DE_TURNOS_POR_CONTATO_POR_DIA).toBe(60);
    expect(limiteEmVigor(null)).toBe(60);
    expect(limiteEmVigor(0)).toBe(60);
    expect(limiteEmVigor(2.5)).toBe(60);
  });

  it("o valor da empresa vale", () => {
    expect(limiteEmVigor(150)).toBe(150);
  });
});

describe("conferirLimiteDeTurnos", () => {
  it("abaixo do teto, o turno segue", async () => {
    const { pool } = poolQueResponde({ limite: null, turnos: 59 });
    await expect(conferirLimiteDeTurnos(pool, { tenantId: ORG, leadId: LEAD, jobId: JOB }, log())).resolves.toBeUndefined();
  });

  it("no teto padrão (60), o turno é recusado com o erro terminal", async () => {
    const { pool, query } = poolQueResponde({ limite: null, turnos: 60 });
    const promessa = conferirLimiteDeTurnos(pool, { tenantId: ORG, leadId: LEAD, jobId: JOB }, log());
    await expect(promessa).rejects.toBeInstanceOf(LimiteDeTurnosDoContatoError);
    await expect(promessa).rejects.toMatchObject({ terminal: true, turnos: 60, limite: 60 });
    // Organização, contato, o próprio job (fora da conta) e o código das recusas.
    expect((query.mock.calls[0] as unknown[])[1]).toEqual([ORG, LEAD, JOB, CODIGO_DO_LIMITE_DE_TURNOS]);
  });

  it("o teto que a empresa escolheu substitui o padrão", async () => {
    const { pool } = poolQueResponde({ limite: 100, turnos: 60 });
    await expect(conferirLimiteDeTurnos(pool, { tenantId: ORG, leadId: LEAD, jobId: JOB }, log())).resolves.toBeUndefined();
  });

  it("leitura que falha deixa o turno seguir (erra para o lado que não cala) e loga", async () => {
    const query = vi.fn(async () => {
      throw new Error("banco fora");
    });
    const registro = log();
    await expect(
      conferirLimiteDeTurnos({ query } as never, { tenantId: ORG, leadId: LEAD, jobId: JOB }, registro),
    ).resolves.toBeUndefined();
    expect((registro as unknown as { warn: ReturnType<typeof vi.fn> }).warn).toHaveBeenCalled();
  });
});

describe("teto de turnos estourado: a conversa vai para a equipe pelo caminho do teto de gasto", () => {
  it("passa à equipe com o motivo próprio, avisa o lead e relança", async () => {
    const chamadas: Array<{ sql: string; params: unknown[] }> = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      chamadas.push({ sql, params });
      return { rows: [], rowCount: 0 };
    });
    const avisarLead = vi.fn(async () => ({ avisado: true as const }));
    const motivosDoBriefing: unknown[] = [];
    const erro = new LimiteDeTurnosDoContatoError(60, 60);

    await expect(
      comHandoffSeOrcamentoAcabar(
        {
          pool: { query } as never,
          tenantId: ORG,
          leadId: LEAD,
          conversationId: CONVERSA,
          briefingDoCheckpoint: async (motivo) => {
            motivosDoBriefing.push(motivo);
            return montarBriefingDaPassagem({ checkpoint: null });
          },
          avisarLead,
          log: log(),
        },
        async () => {
          throw erro;
        },
      ),
    ).rejects.toBe(erro);

    expect(avisarLead).toHaveBeenCalledTimes(1);
    expect(motivosDoBriefing).toEqual([HANDOFF_REASON_LIMITE_DE_TURNOS]);
    expect(chamadas.some((c) => c.sql.includes("set force_human = true"))).toBe(true);
    const conversa = chamadas.find((c) => c.sql.includes("update conversations"));
    expect(conversa?.params).toContain(HANDOFF_REASON_LIMITE_DE_TURNOS);
    const tudo = JSON.stringify(chamadas.map((c) => c.params));
    expect(tudo).toContain(TITULO_DO_HANDOFF_POR_LIMITE_DE_TURNOS);
    expect(tudo).toContain(RESUMO_DO_HANDOFF_POR_LIMITE_DE_TURNOS.slice(0, 40));
  });
});

describe("o fio: o turno real confere o teto antes de qualquer coisa, dentro da escolta", () => {
  it("executarTurnoDoAgente chama conferirLimiteDeTurnos como primeira instrução, e só com job", async () => {
    const { readFileSync } = await import("node:fs");
    const ts = (await import("typescript")).default;
    const fonte = readFileSync("lib/agent-engine/agent/inbound-turn.ts", "utf8");
    const ast = ts.createSourceFile("inbound-turn.ts", fonte, ts.ScriptTarget.Latest, true);
    const nucleo = ast.statements
      .filter(ts.isFunctionDeclaration)
      .find((f) => f.name?.text === "executarTurnoDoAgente");
    expect(nucleo?.body, "executarTurnoDoAgente sumiu de inbound-turn.ts").toBeDefined();
    const primeira = nucleo!.body!.statements[0]!;
    // `if (job && job.contact_id) { await conferirLimiteDeTurnos(...) }`
    expect(ts.isIfStatement(primeira)).toBe(true);
    const texto = primeira.getText(ast);
    expect(texto).toMatch(/^if \(job/);
    expect(texto).toContain("await conferirLimiteDeTurnos(");
  });
});
