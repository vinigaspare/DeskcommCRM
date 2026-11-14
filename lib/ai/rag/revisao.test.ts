// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  DIAS_ATE_AVISAR,
  LIMITE_DE_TRECHOS_PENDENTES,
  avisarSobreAFila,
  filaPedeAviso,
  inicioDaJanela,
} from "./revisao";

/**
 * O anti-morte da fila de revisão (migration 9974): a fila tem teto, a janela
 * do lote não anda enquanto a fila o segura, e a Central avisa quando a fila
 * enche ou para.
 */

const ORG = "fb730000-0000-4000-8000-000000000001";
const FONTE = "fb730000-3333-4000-8000-000000000001";

describe("inicioDaJanela", () => {
  const pedido = new Date("2026-11-13T00:00:00Z");

  it("sem leitura registrada, vale o pedido do cron", () => {
    expect(inicioDaJanela(null, pedido)).toBe(pedido);
    expect(inicioDaJanela({ conversas_lidas_ate: "lixo" }, pedido)).toBe(pedido);
  });

  it("a última leitura antes do pedido alarga a janela até ela", () => {
    const antes = "2026-11-01T00:00:00.000Z";
    expect(inicioDaJanela({ conversas_lidas_ate: antes }, pedido).toISOString()).toBe(antes);
  });

  it("leitura depois do pedido não encolhe a janela", () => {
    expect(inicioDaJanela({ conversas_lidas_ate: "2026-11-13T05:00:00Z" }, pedido)).toBe(pedido);
  });
});

describe("filaPedeAviso", () => {
  const agora = new Date("2026-11-13T12:00:00Z");
  it("fila vazia ou recente não pede aviso", () => {
    expect(filaPedeAviso({ pendentes: 0, maisAntigoEm: null }, agora)).toBeNull();
    expect(filaPedeAviso({ pendentes: 3, maisAntigoEm: "2026-11-12T12:00:00Z" }, agora)).toBeNull();
  });
  it("fila no teto pede aviso de fila cheia", () => {
    expect(
      filaPedeAviso({ pendentes: LIMITE_DE_TRECHOS_PENDENTES, maisAntigoEm: null }, agora),
    ).toBe("cheia");
  });
  it("pendente mais velho que o prazo pede aviso de fila parada", () => {
    const velho = new Date(agora.getTime() - (DIAS_ATE_AVISAR + 1) * 86_400_000).toISOString();
    expect(filaPedeAviso({ pendentes: 1, maisAntigoEm: velho }, agora)).toBe("antiga");
  });
});

/** Uma tabela `agent_inbox_items` em memória, só com o que o aviso usa. */
function centralDeMentira(abertos: Array<{ id: string; ref_id: string }> = []) {
  const itens = abertos.map((a) => ({
    ...a,
    organization_id: ORG,
    kind: "conhecimento_nao_indexado",
    resolved_at: null as string | null,
    status: "open",
  }));
  const inseridos: Array<Record<string, unknown>> = [];
  type Linha = (typeof itens)[number];
  class Cadeia {
    filtros: Array<(l: Linha) => boolean> = [];
    patch: Record<string, unknown> | null = null;
    select() {
      return this;
    }
    eq(c: keyof Linha, v: unknown) {
      this.filtros.push((l) => l[c] === v);
      return this;
    }
    is(c: keyof Linha, v: unknown) {
      this.filtros.push((l) => (l[c] ?? null) === v);
      return this;
    }
    in(c: keyof Linha, vs: unknown[]) {
      this.filtros.push((l) => vs.includes(l[c]));
      return this;
    }
    update(p: Record<string, unknown>) {
      this.patch = p;
      return this;
    }
    then(ok: (v: unknown) => unknown) {
      const casados = itens.filter((l) => this.filtros.every((f) => f(l)));
      if (this.patch) for (const l of casados) Object.assign(l, this.patch);
      return Promise.resolve({ data: casados, error: null }).then(ok);
    }
  }
  const admin = {
    from: () => ({
      select: () => new Cadeia(),
      update: (p: Record<string, unknown>) => new Cadeia().update(p),
      insert: async (linha: Record<string, unknown>) => {
        inseridos.push(linha);
        return { error: null };
      },
    }),
  };
  return { admin: admin as never, itens, inseridos };
}

describe("avisarSobreAFila", () => {
  it("fila cheia abre UM aviso na Central apontando para a fonte de conversas", async () => {
    const c = centralDeMentira();
    await avisarSobreAFila(c.admin, ORG, FONTE, {
      pendentes: LIMITE_DE_TRECHOS_PENDENTES,
      maisAntigoEm: null,
    });
    expect(c.inseridos).toHaveLength(1);
    expect(c.inseridos[0]).toMatchObject({
      organization_id: ORG,
      kind: "conhecimento_nao_indexado",
      severity: "warn",
      ref_kind: "ai_knowledge_source",
      ref_id: FONTE,
    });
  });

  it("com aviso já aberto, não abre outro", async () => {
    const c = centralDeMentira([{ id: "aviso-1", ref_id: FONTE }]);
    await avisarSobreAFila(c.admin, ORG, FONTE, {
      pendentes: LIMITE_DE_TRECHOS_PENDENTES,
      maisAntigoEm: null,
    });
    expect(c.inseridos).toEqual([]);
  });

  it("fila de volta ao normal resolve o aviso aberto", async () => {
    const c = centralDeMentira([{ id: "aviso-1", ref_id: FONTE }]);
    await avisarSobreAFila(c.admin, ORG, FONTE, {
      pendentes: 2,
      maisAntigoEm: new Date().toISOString(),
    });
    expect(c.itens[0]!.status).toBe("resolved");
    expect(c.itens[0]!.resolved_at).not.toBeNull();
    expect(c.inseridos).toEqual([]);
  });
});
