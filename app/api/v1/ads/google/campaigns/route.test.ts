/**
 * GET /api/v1/ads/google/campaigns (Nautilus 6.9).
 *
 * Modos de falha vigiados: atendente lendo custo da empresa; a organização
 * vindo de outro lugar que não a sessão; falha do Google virando 401 (que o
 * cliente leria como sessão caída); período invertido chegando ao Google.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { lerCampanhas, lerConexaoGoogleParaApi } from "@/lib/plataformas-de-anuncio/google/api-google-ads";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({ admin: true })) }));
vi.mock("@/lib/plataformas-de-anuncio/google/api-google-ads", () => ({
  lerConexaoGoogleParaApi: vi.fn(),
  lerCampanhas: vi.fn(),
}));

const { GET } = await import("./route");

const ORG = "22222222-2222-4222-8222-222222222222";
const req = (qs = "") => new NextRequest(`http://localhost/api/v1/ads/google/campaigns${qs}`);

beforeEach(() => {
  vi.mocked(requireRole).mockReset();
  vi.mocked(lerConexaoGoogleParaApi).mockReset();
  vi.mocked(lerCampanhas).mockReset();
  vi.mocked(requireRole).mockResolvedValue({ ok: true, org: { orgId: ORG, role: "manager" } } as never);
  vi.mocked(lerConexaoGoogleParaApi).mockResolvedValue({
    ok: true,
    dados: { refreshToken: "r", customerId: "1234567890", loginCustomerId: null },
  });
});

describe("GET /api/v1/ads/google/campaigns", () => {
  it("exige gerente", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ok: false,
      response: fail("forbidden_role", "não", 403),
    } as never);
    const r = await GET(req());
    expect(r.status).toBe(403);
    expect(requireRole).toHaveBeenCalledWith("manager", expect.anything());
    expect(lerConexaoGoogleParaApi).not.toHaveBeenCalled();
  });

  it("lê a conexão da organização da sessão e devolve a tabela", async () => {
    vi.mocked(lerCampanhas).mockResolvedValue({
      ok: true,
      dados: [
        {
          id: "1",
          nome: "Busca",
          status: "ENABLED",
          tipo: "SEARCH",
          impressoes: 100,
          cliques: 10,
          custo: 20,
          conversoes: 2,
          valorDasConversoes: 0,
          moeda: "BRL",
        },
      ],
    });
    const r = await GET(req("?from=2026-10-01&to=2026-10-31&organization_id=outra"));
    expect(r.status).toBe(200);
    expect(lerConexaoGoogleParaApi).toHaveBeenCalledWith(expect.anything(), ORG);
    expect(lerCampanhas).toHaveBeenCalledWith(expect.anything(), { de: "2026-10-01", ate: "2026-10-31" });
    const corpo = await r.json();
    expect(corpo.data).toMatchObject({
      conta: "123-456-7890",
      moeda: "BRL",
      periodo: { from: "2026-10-01", to: "2026-10-31" },
      totais: { custo: 20, ctr: 10, cpcMedio: 2, custoPorConversao: 10 },
    });
    expect(corpo.data.campanhas).toHaveLength(1);
  });

  it("período invertido não chega ao Google", async () => {
    const r = await GET(req("?from=2026-10-31&to=2026-10-01"));
    expect(r.status).toBe(422);
    expect(lerCampanhas).not.toHaveBeenCalled();
  });

  it.each([
    ["sem_conexao", 422, "ads_sem_conexao"],
    ["sem_developer_token", 422, "ads_google_sem_developer_token"],
    ["reconectar", 422, "ads_google_reconectar"],
    ["sem_permissao", 422, "ads_permissao_insuficiente"],
    ["recusado", 422, "ads_google_recusado"],
    ["cifra_indisponivel", 503, "ads_cifra_indisponivel"],
    ["transitorio", 502, "upstream_unavailable"],
  ] as const)("falha %s vira %i com o código %s, nunca 401", async (falha, status, code) => {
    vi.mocked(lerCampanhas).mockResolvedValue({ ok: false, falha, detalhe: "x" });
    const r = await GET(req());
    expect(r.status).toBe(status);
    expect((await r.json()).error.code).toBe(code);
  });

  it("sem conexão nem chama a leitura", async () => {
    vi.mocked(lerConexaoGoogleParaApi).mockResolvedValue({ ok: false, falha: "sem_conexao", detalhe: "x" });
    const r = await GET(req());
    expect(r.status).toBe(422);
    expect(lerCampanhas).not.toHaveBeenCalled();
  });
});
