import { describe, expect, it } from "vitest";

import { FRASE_DO_MOTIVO } from "@/lib/escalacao/passagem";

import { conversasDistintas, ehMotivoConhecido, fraseDoMotivo } from "./acompanhar-ia";

describe("acompanhar a IA", () => {
  it("conta conversas diferentes, sem contar vazio", () => {
    expect(
      conversasDistintas([{ conversation_id: "a" }, { conversation_id: "a" }, { conversation_id: "b" }, { conversation_id: null }]),
    ).toBe(2);
    expect(conversasDistintas([])).toBe(0);
  });

  it("o motivo conhecido vira a frase do sistema; o desconhecido aparece como veio", () => {
    expect(ehMotivoConhecido("low_sentiment")).toBe(true);
    expect(fraseDoMotivo("low_sentiment")).toBe(FRASE_DO_MOTIVO.low_sentiment);
    expect(fraseDoMotivo("Atendimento passado para uma pessoa")).toBe("Atendimento passado para uma pessoa");
  });
});
