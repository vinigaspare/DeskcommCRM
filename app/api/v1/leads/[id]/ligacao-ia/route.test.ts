// app/api/v1/leads/[id]/ligacao-ia/route.test.ts
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O resumo da ligação sai com a chave de serviço, que ignora a RLS. A rota confere
 * pela sessão se a pessoa enxerga o negócio antes de ler ou de pedir a ligação.
 */
const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  requireSupportWrite: vi.fn(),
  createAdminClient: vi.fn(),
  createClient: vi.fn(),
  audit: vi.fn(),
  carregarContextoParaLigar: vi.fn(),
  decidirSePodeLigar: vi.fn(),
  pedirLigacaoDaIa: vi.fn(),
}));

vi.mock("@/lib/auth/require-role", () => ({ requireRole: mocks.requireRole }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: mocks.requireSupportWrite }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/voice/ligacao-ia/pedir", () => ({ pedirLigacaoDaIa: mocks.pedirLigacaoDaIa }));
vi.mock("@/lib/voice/ligacao-ia/pode-ligar", () => ({
  carregarContextoParaLigar: mocks.carregarContextoParaLigar,
  decidirSePodeLigar: mocks.decidirSePodeLigar,
  MENSAGEM_DE_NAO_LIGAR: {},
}));

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORG_ID = "22222222-2222-4222-8222-222222222222";
const LEAD_ID = "33333333-3333-4333-8333-333333333333";

function montarMundo(opts: { negocioVisivel: boolean }) {
  const filtros: Array<[string, unknown]> = [];
  mocks.requireRole.mockResolvedValue({ ok: true, user: { id: USER_ID, idioma: "pt-BR" }, org: { orgId: ORG_ID } });
  mocks.requireSupportWrite.mockResolvedValue(null);
  const cadeia: Record<string, unknown> = {};
  cadeia.select = () => cadeia;
  cadeia.eq = (coluna: string, valor: unknown) => {
    filtros.push([coluna, valor]);
    return cadeia;
  };
  cadeia.maybeSingle = async () => ({ data: opts.negocioVisivel ? { id: LEAD_ID } : null, error: null });
  mocks.createClient.mockResolvedValue({
    from: (tabela: string) => {
      if (tabela !== "crm_leads") throw new Error(`tabela não mockada na sessão: ${tabela}`);
      return cadeia;
    },
  });
  mocks.createAdminClient.mockReturnValue({
    from: () => {
      const leitura: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) leitura[m] = () => leitura;
      leitura.limit = async () => ({ data: [], error: null });
      return leitura;
    },
  });
  mocks.carregarContextoParaLigar.mockResolvedValue({
    negocio: { id: LEAD_ID },
    fatos: { agenteDeVozId: "a1", troncoEndpoint: "t1" },
  });
  mocks.decidirSePodeLigar.mockReturnValue({ ok: true });
  mocks.pedirLigacaoDaIa.mockResolvedValue({ ok: true, ligacaoId: "l1", agendadaPara: "2026-11-06T12:00:00Z", jaEstavaNaFila: false });
  return { filtros };
}

const params = { params: Promise.resolve({ id: LEAD_ID }) };
const url = `http://localhost/api/v1/leads/${LEAD_ID}/ligacao-ia`;

async function ler() {
  const { GET } = await import("./route");
  return GET(new NextRequest(url), params);
}
async function pedir() {
  const { POST } = await import("./route");
  return POST(new NextRequest(url, { method: "POST", body: JSON.stringify({ motivo: "retomar" }) }), params);
}

describe("ligação da IA respeita a visibilidade do negócio", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET: negócio fora do alcance da sessão responde 404 sem ler com a chave de serviço", async () => {
    montarMundo({ negocioVisivel: false });
    const res = await ler();
    expect(res.status).toBe(404);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
    expect(mocks.carregarContextoParaLigar).not.toHaveBeenCalled();
  });

  it("GET: negócio visível segue respondendo, e a pergunta filtra pela organização da sessão", async () => {
    const { filtros } = montarMundo({ negocioVisivel: true });
    const res = await ler();
    expect(res.status).toBe(200);
    expect(filtros).toContainEqual(["organization_id", ORG_ID]);
    expect(filtros).toContainEqual(["id", LEAD_ID]);
  });

  it("POST: negócio fora do alcance da sessão responde 404 e não põe ligação na fila", async () => {
    montarMundo({ negocioVisivel: false });
    const res = await pedir();
    expect(res.status).toBe(404);
    expect(mocks.pedirLigacaoDaIa).not.toHaveBeenCalled();
  });
});
