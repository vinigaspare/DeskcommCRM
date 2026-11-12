import { describe, expect, it } from "vitest";

import { tetoPorEmpresa } from "./queue";

/**
 * O teto de turnos rodando de uma empresa quando outra disputa a vaga
 * (migration 9969). A régua do claim é medida no banco real em
 * `tests/invariants/lote5-recursos.test.ts`; aqui, só o default do knob.
 */
describe("tetoPorEmpresa", () => {
  it("sem o knob, vale a metade do cap global", () => {
    expect(tetoPorEmpresa(8)).toBe(4);
    expect(tetoPorEmpresa(5)).toBe(2);
  });

  it("nunca abaixo de 1, mesmo com cap global de 1", () => {
    expect(tetoPorEmpresa(1)).toBe(1);
  });

  it("o knob manda, mas não passa do cap global", () => {
    expect(tetoPorEmpresa(8, 3)).toBe(3);
    expect(tetoPorEmpresa(8, 20)).toBe(8);
  });
});
