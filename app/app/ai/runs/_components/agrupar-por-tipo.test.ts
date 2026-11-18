import { describe, expect, it } from "vitest";

import { agruparPorTipo, type Execucao } from "./agrupar-por-tipo";

function execucao(over: Partial<Execucao>): Execucao {
  return {
    id: "x",
    purpose: "agent_turn",
    pontoRotulo: "Responder o cliente",
    provider: "anthropic",
    provedorRotulo: "Anthropic (Claude)",
    model: "claude-haiku-4-5",
    status: "ok",
    error_code: null,
    error_message: null,
    http_status: null,
    consequencia: null,
    oQueFazer: null,
    porQueEsteModelo: null,
    input_tokens: 10,
    output_tokens: 2,
    cost_cents: 0.1,
    latency_ms: 900,
    created_at: "2026-11-16T12:00:00Z",
    ...over,
  };
}

describe("agruparPorTipo", () => {
  it("junta por tipo, na ordem em que o tipo aparece, e conta falhas e custo", () => {
    const grupos = agruparPorTipo([
      execucao({
        id: "a",
        purpose: "sentiment_classify",
        pontoRotulo: "Medir o clima da conversa",
        cost_cents: 0.5,
      }),
      execucao({ id: "b", cost_cents: 2 }),
      execucao({ id: "c", status: "erro", cost_cents: null }),
      execucao({
        id: "d",
        purpose: "sentiment_classify",
        pontoRotulo: "Medir o clima da conversa",
        cost_cents: 0.25,
      }),
    ]);
    expect(grupos.map((g) => g.purpose)).toEqual(["sentiment_classify", "agent_turn"]);
    expect(grupos[0]).toMatchObject({
      rotulo: "Medir o clima da conversa",
      falhas: 0,
      custoCents: 0.75,
    });
    expect(grupos[0]!.itens.map((e) => e.id)).toEqual(["a", "d"]);
    // Custo nulo (a falha não cobrou) não vira NaN nem derruba a soma do grupo.
    expect(grupos[1]).toMatchObject({ falhas: 1, custoCents: 2 });
  });

  it("sem execução nenhuma, não há grupo", () => {
    expect(agruparPorTipo([])).toEqual([]);
  });
});
