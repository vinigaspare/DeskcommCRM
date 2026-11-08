/**
 * Entrar numa empresa da agência e o dono remover a agência (Nautilus 6.10).
 *
 * Modos de falha vigiados: admin da agência entrando em empresa de OUTRA
 * agência; quem está aqui pela agência removendo a própria agência; recusa do
 * banco virando 500.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { lerAgenciaDaSessao } from "@/lib/nautilus/agencia/agencia";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/nautilus/agencia/agencia", () => ({ lerAgenciaDaSessao: vi.fn() }));

const { POST: entrar } = await import("./empresas/[id]/entrar/route");
const { POST: remover } = await import("./remover/route");

const AGENCIA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EMPRESA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const USER = "11111111-1111-4111-8111-111111111111";

let rpc: ReturnType<typeof vi.fn>;
let ligacao: unknown;
let filtros: [string, unknown][];

beforeEach(() => {
  vi.clearAllMocks();
  filtros = [];
  ligacao = { id: "l1" };
  rpc = vi.fn(async () => ({ data: { id: "v1", changed: true }, error: null }));
  const consulta = {
    select: vi.fn(() => consulta),
    eq: vi.fn((col: string, val: unknown) => {
      filtros.push([col, val]);
      return consulta;
    }),
    maybeSingle: vi.fn(async () => ({ data: ligacao, error: null })),
  };
  vi.mocked(createAdminClient).mockReturnValue({ rpc, from: vi.fn(() => consulta) } as never);
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: USER, idioma: "pt-BR" },
    org: { orgId: AGENCIA, role: "admin" },
  } as never);
  vi.mocked(lerAgenciaDaSessao).mockResolvedValue({ ok: true, agenciaId: AGENCIA, nome: "Agência" });
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = () => new NextRequest("http://localhost/x", { method: "POST" });

describe("POST /api/v1/agencia/empresas/:id/entrar", () => {
  it("entra numa empresa desta agência e audita", async () => {
    const r = await entrar(req(), ctx(EMPRESA));
    expect(r.status).toBe(200);
    expect(filtros).toEqual(expect.arrayContaining([["agencia_id", AGENCIA], ["organization_id", EMPRESA]]));
    expect(rpc).toHaveBeenCalledWith("fn_agencia_entrar", { p_actor: USER, p_empresa: EMPRESA });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "agencia.entrou", organizationId: EMPRESA }));
  });

  it("empresa que não é desta agência: 404, sem chamar o banco", async () => {
    ligacao = null;
    const r = await entrar(req(), ctx(EMPRESA));
    expect(r.status).toBe(404);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("quem não administra a agência: 403", async () => {
    vi.mocked(lerAgenciaDaSessao).mockResolvedValue({ ok: false, motivo: "sem_permissao" });
    const r = await entrar(req(), ctx(EMPRESA));
    expect(r.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/agencia/empresas/:id/entrar, recusa do banco", () => {
  it("quem foi revogado na empresa: 403 dizendo como voltar, sem auditar", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "vinculo_revogado_pelo_dono" } });
    const r = await entrar(req(), ctx(EMPRESA));
    const corpo = await r.json();
    expect(r.status).toBe(403);
    expect(corpo.error.code).toBe("vinculo_revogado_pelo_dono");
    expect(corpo.error.message).toContain("peça um convite na Equipe");
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/agencia/remover", () => {
  it("o dono remove a agência da empresa ATIVA e audita", async () => {
    rpc.mockResolvedValue({ data: { agencia_id: AGENCIA, vinculos_encerrados: 2 }, error: null });
    const r = await remover();
    expect(r.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fn_empresa_remover_agencia", { p_actor: USER, p_empresa: AGENCIA });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "agencia.removida" }));
    expect((await r.json()).data).toEqual({
      agencia_removida: true,
      vinculos_encerrados: 2,
      tokens_revogados: 0,
      convites_revogados: 0,
    });
  });

  it("tokens e convites revogados pela remoção aparecem na resposta e no rastro", async () => {
    rpc.mockResolvedValue({
      data: { agencia_id: AGENCIA, vinculos_encerrados: 1, tokens_revogados: 2, convites_revogados: 1 },
      error: null,
    });
    const r = await remover();
    expect(r.status).toBe(200);
    expect((await r.json()).data).toMatchObject({ tokens_revogados: 2, convites_revogados: 1 });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "agencia.removida",
        metadata: expect.objectContaining({ tokens_revogados: 2, convites_revogados: 1 }),
      }),
    );
  });

  it("quem está pela agência não remove: 403 com o motivo", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "dono_required" } });
    const r = await remover();
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe("dono_required");
    expect(audit).not.toHaveBeenCalled();
  });
});
