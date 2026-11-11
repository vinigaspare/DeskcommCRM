/** O NPS da campanha de pesquisa (6.6, Fase 5): promotores menos detratores. */
import { describe, expect, it } from "vitest";

import { resumoDoNps } from "./campanha";

describe("NPS da campanha", () => {
  it("9 e 10 promovem, 0 a 6 detratam, 7 e 8 ficam neutros", () => {
    expect(resumoDoNps([10, 9, 8, 7, 6])).toEqual({ nps: 20, media: 8, respostas: 5 });
    expect(resumoDoNps([10])).toEqual({ nps: 100, media: 10, respostas: 1 });
    expect(resumoDoNps([0, 3])).toEqual({ nps: -100, media: 1.5, respostas: 2 });
  });

  it("sem resposta válida não há NPS", () => {
    expect(resumoDoNps([])).toBeNull();
    expect(resumoDoNps([11, 7.5, -1])).toBeNull();
  });
});
