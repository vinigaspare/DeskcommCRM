/**
 * O desenho do roteador lê as intenções do editor. O que este arquivo mede é a
 * regra pura: intenção sem nome não vira ramo, e agente que não existe mais
 * aparece como ausente em vez de sumir com o ramo.
 */
import { describe, expect, it } from "vitest";

import { ramosDoRoteador } from "./_desenho";

const AGENTES = [
  { id: "a1", name: "Recepção" },
  { id: "a2", name: "Orçamentos" },
];

describe("ramos do desenho do roteador", () => {
  it("cada intenção com nome vira um ramo com o agente dela", () => {
    const ramos = ramosDoRoteador(
      [
        { key: "m1", intent_name: " quer marcar ", agent_id: "a1" },
        { key: "m2", intent_name: "pediu orçamento", agent_id: "a2" },
      ],
      AGENTES,
    );
    expect(ramos).toEqual([
      { chave: "m1", intencao: "quer marcar", destino: "Recepção" },
      { chave: "m2", intencao: "pediu orçamento", destino: "Orçamentos" },
    ]);
  });

  it("intenção ainda sem nome fica de fora, e agente removido não derruba o ramo", () => {
    const ramos = ramosDoRoteador(
      [
        { key: "m1", intent_name: "   ", agent_id: "a1" },
        { key: "m2", intent_name: "suporte", agent_id: "sumiu" },
      ],
      AGENTES,
    );
    expect(ramos).toEqual([{ chave: "m2", intencao: "suporte", destino: null }]);
  });
});
