import { describe, expect, it } from "vitest";

import { dadosDoCopiloto, limparAnotacaoDaIA } from "./copiloto";

describe("limparAnotacaoDaIA", () => {
  it("tira id interno do lead e nome de ferramenta, e mantém o resto", () => {
    expect(
      limparAnotacaoDaIA("Renan Oliveira (V4 COMPANY, lead c955e8be) conversa com o assistente."),
    ).toBe("Renan Oliveira (V4 COMPANY) conversa com o assistente.");
    expect(
      limparAnotacaoDaIA("trocar o título da oportunidade com crm_update_lead, mover com crm_move_lead_stage e anotar."),
    ).toBe("trocar o título da oportunidade, mover e anotar.");
  });

  it("texto vazio ou só ruído vira null", () => {
    expect(limparAnotacaoDaIA("")).toBeNull();
    expect(limparAnotacaoDaIA(null)).toBeNull();
    expect(limparAnotacaoDaIA("  crm_update_lead  ")).toBeNull();
  });
});

describe("dadosDoCopiloto", () => {
  it("sem anotação, tudo null", () => {
    expect(dadosDoCopiloto(null)).toEqual({ resumo: null, proximo_passo: null, anotado_em: null });
  });

  it("leva a data da anotação", () => {
    const d = dadosDoCopiloto({ rolling_summary: "Resumo.", next_action: "Perguntar o prazo.", created_at: "2026-10-31T12:17:00Z" });
    expect(d).toEqual({ resumo: "Resumo.", proximo_passo: "Perguntar o prazo.", anotado_em: "2026-10-31T12:17:00Z" });
  });
});
