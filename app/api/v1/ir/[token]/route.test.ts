import { beforeEach, describe, expect, it, vi } from "vitest";

const inserir = vi.fn();
let contato: { is_anonymized: boolean } | null = null;

vi.mock("@/lib/automation/link-rastreado", () => ({
  lerTokenDoLink: (token: string) =>
    token === "valido" ? { o: "org-1", r: "r1", b: "b1", c: "c1", u: "https://exemplo.test/oferta" } : null,
  codigoDoClique: (id: string) => `cod-${id}`,
  destinoComCodigo: (url: string, codigo: string) => `${url}?mdm=${codigo}`,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      if (tabela === "contacts") {
        const consulta = {
          select: () => consulta,
          eq: () => consulta,
          maybeSingle: async () => ({ data: contato, error: null }),
        };
        return consulta;
      }
      return {
        insert: (linha: unknown) => {
          inserir(linha);
          return { select: () => ({ single: async () => ({ data: { id: "k1" }, error: null }) }) };
        },
      };
    },
  }),
}));

async function abrir(token: string): Promise<Response> {
  const { GET } = await import("./route");
  return GET(new Request(`https://app.test/api/v1/ir/${token}`), { params: Promise.resolve({ token }) });
}

describe("GET /api/v1/ir/[token]", () => {
  beforeEach(() => {
    inserir.mockClear();
    contato = { is_anonymized: false };
  });

  it("grava o clique e leva o código ao destino", async () => {
    const r = await abrir("valido");
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).toBe("https://exemplo.test/oferta?mdm=cod-k1");
    expect(inserir).toHaveBeenCalledTimes(1);
  });

  it("contato anonimizado: o link abre, sem clique gravado e sem código", async () => {
    contato = { is_anonymized: true };
    const r = await abrir("valido");
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).toBe("https://exemplo.test/oferta");
    expect(inserir).not.toHaveBeenCalled();
  });

  it("token inválido não redireciona", async () => {
    const r = await abrir("forjado");
    expect(r.status).toBe(404);
    expect(inserir).not.toHaveBeenCalled();
  });
});
