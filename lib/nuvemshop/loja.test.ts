/**
 * A empresa da loja só é devolvida quando há uma linha só para a loja. Duas
 * linhas é estado que o índice único da 9956 não deixa nascer; se aparecer,
 * ninguém recebe o evento (em vez de cair na primeira linha que vier).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));

import { integracaoDaLoja } from "./loja";

function admin(linhas: unknown[], erro: { message: string } | null = null) {
  const q = { select: () => q, eq: () => q, limit: async () => ({ data: linhas, error: erro }) };
  return { from: () => q } as never;
}

const linha = (org: string) => ({ id: `i-${org}`, organization_id: org, webhook_secret_encrypted: "\\x00" });

describe("integracaoDaLoja", () => {
  it("uma linha: devolve a empresa", async () => {
    expect(await integracaoDaLoja(admin([linha("a")]), "1")).toEqual({ ok: true, integracao: linha("a") });
  });
  it("duas linhas para a mesma loja: ninguém recebe", async () => {
    expect(await integracaoDaLoja(admin([linha("a"), linha("b")]), "1")).toEqual({ ok: false, motivo: "repetida" });
  });
  it("nenhuma linha ou erro de leitura: não encontrada", async () => {
    expect(await integracaoDaLoja(admin([]), "1")).toEqual({ ok: false, motivo: "nao_encontrada" });
    expect(await integracaoDaLoja(admin([], { message: "x" }), "1")).toEqual({ ok: false, motivo: "erro_de_leitura" });
  });
});
