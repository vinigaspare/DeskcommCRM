import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/client", () => ({ apiClient: {} }));

import { resumoDoPlano } from "./_client";

const t = (texto: string) => texto;
const passo = (vence_em_dias: number) => ({
  ordem: 1,
  titulo: "Ligar",
  descricao: null,
  vence_em_dias,
  prioridade: "medium" as const,
  atribuir_a: "dono_do_lead" as const,
});

describe("resumoDoPlano", () => {
  it("diz quantas tarefas e em quantos dias a última vence", () => {
    expect(resumoDoPlano(t, { passos: [passo(0), passo(2), passo(15), passo(5)] })).toBe(
      "4 tarefas em 15 dias",
    );
  });

  it("singular de tarefa e de dia, e o plano que vence no mesmo dia", () => {
    expect(resumoDoPlano(t, { passos: [passo(1)] })).toBe("1 tarefa em 1 dia");
    expect(resumoDoPlano(t, { passos: [passo(0), passo(0)] })).toBe("2 tarefas no mesmo dia");
  });
});
