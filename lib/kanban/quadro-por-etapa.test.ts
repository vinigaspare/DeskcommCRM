/**
 * A ponte entre a barra e `fn_quadro_do_funil` (migration 9976), e as contas do
 * cache do quadro por coluna. A PARIDADE de cada filtro com `applyFilters` é
 * medida no banco de verdade (`tests/invariants/quadro-do-funil-por-etapa.test.ts`);
 * aqui ficam as bordas da tradução e do "Carregar mais".
 */
import { describe, expect, it } from "vitest";

import type { Lead } from "@/lib/types/leads";

import {
  CARDS_CARREGADOS_MAX,
  assinaturaDoQuadro,
  colunasDaResposta,
  corteDeParado,
  filtrosDoQuadro,
  hojeDaTela,
  juntaPaginaDaEtapa,
  limitesDaUrl,
  limitesDasColunas,
  motivosDaCategoriaNoFunil,
  moveNasColunas,
  totaisDaColuna,
  totaisDoQuadro,
  type ColunaDoQuadro,
} from "./quadro-por-etapa";

const U = "11111111-1111-4111-8111-111111111111";
const A = "22222222-2222-4222-8222-222222222222";
const E1 = "33333333-3333-4333-8333-333333333331";
const E2 = "33333333-3333-4333-8333-333333333332";
const ctx = { settings: {}, hoje: "2026-11-24" };

const coluna = (over: Partial<ColunaDoQuadro> & { stage_id: string }): ColunaDoQuadro => ({
  total: 0,
  carregados: 0,
  moedas: [],
  primeira_posicao: null,
  ultima_posicao: null,
  ...over,
});

const lead = (id: string, stage: string, over: Partial<Lead> = {}) =>
  ({ id, stage_id: stage, position_in_stage: 1000, ...over }) as Lead;

describe("filtrosDoQuadro", () => {
  it("sem filtro nenhum, nada vai ao banco", () => {
    expect(filtrosDoQuadro({ status: "all", owner: "any" }, ctx)).toEqual({});
  });

  it("dono humano, agente e 'sem responsável' viram três chaves diferentes", () => {
    expect(filtrosDoQuadro({ owner: U }, ctx)).toEqual({ dono_usuario: U });
    expect(filtrosDoQuadro({ owner: `agent:${A}` }, ctx)).toEqual({ dono_agente: A });
    expect(filtrosDoQuadro({ owner: "unassigned" }, ctx)).toEqual({ sem_dono: true });
  });

  it("dono que não é uuid não casa ninguém (como applyFilters), sem derrubar o cast", () => {
    expect(filtrosDoQuadro({ owner: "lixo" }, ctx).dono_usuario).toBe(
      "00000000-0000-0000-0000-000000000000",
    );
    expect(filtrosDoQuadro({ owner: "agent:" }, ctx).dono_agente).toBe(
      "00000000-0000-0000-0000-000000000000",
    );
  });

  it("etiquetas normalizadas, com o modo; uma etiqueta é E", () => {
    expect(filtrosDoQuadro({ tag: [" vip ", "vip", "lote"], tagMode: "ou" }, ctx)).toEqual({
      etiquetas: ["vip", "lote"],
      modo: "ou",
    });
    expect(filtrosDoQuadro({ tag: "vip" }, ctx)).toEqual({ etiquetas: ["vip"], modo: "e" });
  });

  it("a busca vai aparada e em minúsculas; a de telefone leva também os dígitos", () => {
    expect(filtrosDoQuadro({ search: "  Clínica  " }, ctx)).toEqual({ busca: "clínica" });
    expect(filtrosDoQuadro({ search: "(11) 99999-8888" }, ctx)).toEqual({
      busca: "(11) 99999-8888",
      busca_digitos: "11999998888",
    });
    expect(filtrosDoQuadro({ search: "Pedido 2" }, ctx)).toEqual({ busca: "pedido 2" });
  });

  it("atrasados levam o HOJE de quem olha; parados, só a marca", () => {
    expect(filtrosDoQuadro({ overdueOnly: true, stalledOnly: true }, ctx)).toEqual({
      atrasados_antes: "2026-11-24",
      parados: true,
    });
  });

  it("motivo exato e categoria (resolvida no funil)", () => {
    const settings = { lost_reasons: [{ label: "Concorrente", categoria: "Nós" }] };
    const f = filtrosDoQuadro(
      { lostReason: "price", lostCategory: "Nós" },
      { settings, hoje: "x" },
    );
    expect(f.motivo).toBe("price");
    expect(f.motivos_da_categoria).toEqual(expect.arrayContaining(["Concorrente", "price"]));
  });
});

describe("motivosDaCategoriaNoFunil", () => {
  it("o cadastro do funil vence o padrão do canônico (a mesma ordem de categoriaDoMotivo)", () => {
    const settings = { lost_reasons: [{ label: "price", categoria: "Cliente" }] };
    expect(motivosDaCategoriaNoFunil("Nós", settings)).not.toContain("price");
    expect(motivosDaCategoriaNoFunil("Cliente", settings)).toContain("price");
  });

  it("categoria que nenhum motivo tem é lista vazia (o banco não casa nada)", () => {
    expect(motivosDaCategoriaNoFunil("Inexistente", {})).toEqual([]);
  });
});

describe("hojeDaTela e corteDeParado", () => {
  it("só aceita data que existe", () => {
    expect(hojeDaTela("2026-11-24")).toBe("2026-11-24");
    expect(hojeDaTela("2026-02-30")).toBeNull();
    expect(hojeDaTela("24/11/2026")).toBeNull();
    expect(hojeDaTela(null)).toBeNull();
  });

  it("o corte de parado é DIAS_PARA_PARADO dias antes de agora", () => {
    const agora = new Date("2026-11-24T12:00:00Z");
    expect(corteDeParado(agora).toISOString()).toBe("2026-11-21T12:00:00.000Z");
  });
});

describe("colunasDaResposta e os totais", () => {
  it("números do jsonb (string ou número) viram número; carregados = offset + página", () => {
    const colunas = colunasDaResposta(
      {
        etapas: [
          {
            stage_id: E1,
            total: "120",
            moedas: [{ moeda: null, soma_cents: "500", com_valor: "2", ponderado_cents: null }],
            primeira_posicao: "1000",
            ultima_posicao: 9000,
          },
        ],
        cards: [
          { id: "a", stage_id: E1, posicao_seguinte: null },
          { id: "b", stage_id: E1, posicao_seguinte: "2000" },
        ],
      },
      50,
    );
    expect(colunas[E1]).toEqual({
      stage_id: E1,
      total: 120,
      carregados: 52,
      moedas: [{ moeda: null, soma_cents: 500, com_valor: 2, ponderado_cents: null }],
      primeira_posicao: 1000,
      ultima_posicao: 9000,
    });
  });

  it("moeda nula soma com a padrão; moeda sem valor nenhum não entra; ponderado só se houver", () => {
    const t = totaisDaColuna({
      moedas: [
        { moeda: null, soma_cents: 100, com_valor: 1, ponderado_cents: 30 },
        { moeda: "BRL", soma_cents: 200, com_valor: 2, ponderado_cents: 60 },
        { moeda: "USD", soma_cents: 0, com_valor: 0, ponderado_cents: 0 },
      ],
    });
    expect(Object.fromEntries(t.totais)).toEqual({ BRL: 300 });
    expect(Object.fromEntries(t.comValor)).toEqual({ BRL: 3 });
    expect(Object.fromEntries(t.ponderados ?? new Map())).toEqual({ BRL: 90 });
    expect(
      totaisDaColuna({
        moedas: [{ moeda: "BRL", soma_cents: 1, com_valor: 1, ponderado_cents: null }],
      }).ponderados,
    ).toBeNull();
  });

  it("o total do quadro é a soma das colunas, por moeda", () => {
    const r = totaisDoQuadro({
      [E1]: coluna({
        stage_id: E1,
        total: 3,
        moedas: [{ moeda: "BRL", soma_cents: 10, com_valor: 1, ponderado_cents: null }],
      }),
      [E2]: coluna({
        stage_id: E2,
        total: 4,
        moedas: [{ moeda: "USD", soma_cents: 5, com_valor: 1, ponderado_cents: null }],
      }),
    });
    expect(r.quantos).toBe(7);
    expect(Object.fromEntries(r.totais)).toEqual({ BRL: 10, USD: 5 });
  });
});

describe("Carregar mais", () => {
  const assinatura = assinaturaDoQuadro({ status: "open" }, "quadro");
  const atual = {
    pipeline: {},
    stages: [],
    leads: [lead("a", E1), lead("b", E1, { title: "velho" }), lead("x", E2)],
    colunas: { [E1]: coluna({ stage_id: E1, total: 4, carregados: 2 }) },
    assinatura,
  };

  it("junta a página da etapa: troca o que já estava, acrescenta o novo, atualiza a coluna", () => {
    const pagina = {
      pipeline: {},
      stages: [],
      leads: [lead("b", E1, { title: "novo" }), lead("c", E1)],
      colunas: { [E1]: coluna({ stage_id: E1, total: 4, carregados: 4 }) },
      assinatura,
    };
    const junto = juntaPaginaDaEtapa(atual, pagina, E1);
    expect(junto.leads.map((l) => l.id)).toEqual(["a", "b", "x", "c"]);
    expect(junto.leads.find((l) => l.id === "b")?.title).toBe("novo");
    expect(junto.colunas?.[E1]?.carregados).toBe(4);
  });

  it("página de outra pergunta (o filtro mudou no meio) não entra", () => {
    const pagina = { ...atual, leads: [lead("z", E1)], assinatura: "quadro?status=won" };
    expect(juntaPaginaDaEtapa(atual, pagina, E1)).toBe(atual);
  });

  it("o refetch pede o que cada coluna já tem, só acima de uma página e até o teto", () => {
    expect(
      limitesDasColunas({
        [E1]: coluna({ stage_id: E1, carregados: 50 }),
        [E2]: coluna({ stage_id: E2, carregados: 5000 }),
      }),
    ).toEqual({ [E2]: CARDS_CARREGADOS_MAX });
    expect(limitesDaUrl([`${E1}:150`, "lixo:9", `${E2}:0`, `${E2}:abc`])).toEqual({ [E1]: 150 });
  });

  it("o arrasto entre colunas anda o total e o carregado dos dois lados", () => {
    const antes = {
      [E1]: coluna({ stage_id: E1, total: 10, carregados: 10 }),
      [E2]: coluna({ stage_id: E2, total: 3, carregados: 3 }),
    };
    expect(moveNasColunas(antes, E1, E2)).toEqual({
      [E1]: coluna({ stage_id: E1, total: 9, carregados: 9 }),
      [E2]: coluna({ stage_id: E2, total: 4, carregados: 4 }),
    });
    expect(moveNasColunas(antes, E1, E1)).toBe(antes);
  });
});
