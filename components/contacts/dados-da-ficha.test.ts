import { describe, expect, it } from "vitest";

import { proximaTarefa } from "./dados-da-ficha";

describe("proximaTarefa — a tarefa do resumo do contato", () => {
  it("sem tarefa aberta, não há próxima", () => {
    expect(proximaTarefa([])).toBeNull();
  });

  it("escolhe a que vence primeiro, em qualquer ordem de chegada", () => {
    const tarefas = [
      { id: "b", due_date: "2026-11-20T15:00:00.000Z" },
      { id: "a", due_date: "2026-11-16T15:30:00.000Z" },
      { id: "c", due_date: "2026-11-18T09:00:00.000Z" },
    ];
    expect(proximaTarefa(tarefas)?.id).toBe("a");
  });

  it("tarefa sem prazo só vence quando nenhuma tem prazo", () => {
    expect(
      proximaTarefa([
        { id: "sem", due_date: null },
        { id: "com", due_date: "2026-12-01T00:00:00.000Z" },
      ])?.id,
    ).toBe("com");
    expect(proximaTarefa([{ id: "um", due_date: null }, { id: "dois" }])?.id).toBe("um");
  });
});
