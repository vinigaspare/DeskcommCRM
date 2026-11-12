/** A lista colada da planilha: nome e telefone em qualquer separador comum, cabeçalho e linha sem telefone fora. */
import { describe, expect, it } from "vitest";

import { lerListaColada, telefoneDaLinha } from "./lista-colada";

describe("lista colada", () => {
  it("lê ponto e vírgula, tab e vírgula, e pula o cabeçalho", () => {
    expect(lerListaColada("Nome;Telefone\nRenan; (54) 99640-4251\nAna\t11 98765-4321\nJoão Silva, +55 51 99999-0000\n\nsem telefone")).toEqual([
      { nome: "Renan", telefone: "(54) 99640-4251" },
      { nome: "Ana", telefone: "11 98765-4321" },
      { nome: "João Silva", telefone: "+55 51 99999-0000" },
    ]);
  });

  it("telefone sem DDI ganha o +55; curto demais fica de fora", () => {
    expect(telefoneDaLinha("(54) 99640-4251")).toBe("+5554996404251");
    expect(telefoneDaLinha("+55 51 99999-0000")).toBe("+5551999990000");
    expect(telefoneDaLinha("1234")).toBeNull();
  });
});
