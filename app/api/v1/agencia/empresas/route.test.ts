/**
 * POST /api/v1/agencia/empresas (Nautilus 6.10).
 *
 * Modos de falha vigiados: agência vindo do corpo em vez da sessão; empresa
 * que não é agência criando; cópia que falha deixando empresa pela metade;
 * convite ao dono que não sai; recusa do banco virando 500 genérico.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { issueInvite } from "@/lib/auth/issue-invite";
import { requireRole } from "@/lib/auth/require-role";
import { lerAgenciaDaSessao } from "@/lib/nautilus/agencia/agencia";
import { copiarModelo } from "@/lib/nautilus/agencia/copiar-modelo";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/issue-invite", () => ({ issueInvite: vi.fn(async () => ({ email_dispatched: false })) }));
vi.mock("@/lib/nautilus/empresa-nova", () => ({ ligarInterfaceNovaNaEmpresaCriada: vi.fn(async () => undefined) }));
vi.mock("@/lib/nautilus/agencia/copiar-modelo", () => ({ copiarModelo: vi.fn() }));
vi.mock("@/lib/nautilus/agencia/agencia", async () => {
  const real = await vi.importActual<typeof import("@/lib/nautilus/agencia/agencia")>("@/lib/nautilus/agencia/agencia");
  return { ...real, lerAgenciaDaSessao: vi.fn() };
});

const { POST } = await import("./route");

const AGENCIA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OUTRA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MODELO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const NOVA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const USER = "11111111-1111-4111-8111-111111111111";

const RESUMO = {
  funis: 1,
  etapas: 5,
  gruposDeRespostas: 0,
  respostas: 2,
  respostasSemMidia: 0,
  tiposDeAgenda: 1,
  agentes: 1,
  automacoes: 2,
  automacoesParaRevisar: [],
  etiquetas: 3,
  macros: 0,
};

let rpc: ReturnType<typeof vi.fn>;
let apagar: ReturnType<typeof vi.fn>;
let gravarConvite: ReturnType<typeof vi.fn>;

const req = (body: unknown) =>
  new NextRequest("http://localhost/api/v1/agencia/empresas", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  vi.clearAllMocks();
  rpc = vi.fn(async () => ({
    data: { id: NOVA, display_name: "Clínica Sol", invite_id: "inv", issued_at: 1 },
    error: null,
  }));
  apagar = vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) }));
  gravarConvite = vi.fn(async () => ({ error: null }));
  vi.mocked(createAdminClient).mockReturnValue({
    rpc,
    from: vi.fn(() => ({ delete: apagar, upsert: gravarConvite })),
  } as never);
  vi.mocked(issueInvite).mockResolvedValue({
    email: "dono@exemplo.test",
    invite_id: "inv",
    expires_at: "2026-11-13T00:00:00.000Z",
    email_dispatched: false,
    accept_url: "http://localhost/team/accept-invite/x",
  } as never);
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: USER, email: "agencia@exemplo.test", idioma: "pt-BR" },
    org: { orgId: AGENCIA, role: "admin" },
  } as never);
  vi.mocked(lerAgenciaDaSessao).mockResolvedValue({ ok: true, agenciaId: AGENCIA, nome: "Agência Exemplo" });
  vi.mocked(copiarModelo).mockResolvedValue(RESUMO);
});

describe("POST /api/v1/agencia/empresas", () => {
  it("exige admin", async () => {
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: fail("forbidden_role", "não", 403) } as never);
    const r = await POST(req({ nome: "Clínica Sol", modelo_id: MODELO }));
    expect(r.status).toBe(403);
    expect(requireRole).toHaveBeenCalledWith("admin", expect.anything());
    expect(rpc).not.toHaveBeenCalled();
  });

  it("empresa que não é agência não cria", async () => {
    vi.mocked(lerAgenciaDaSessao).mockResolvedValue({ ok: false, motivo: "nao_e_agencia" });
    const r = await POST(req({ nome: "Clínica Sol", modelo_id: MODELO }));
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe("agencia_required");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("cria pela agência da SESSÃO, copia o modelo e audita", async () => {
    const r = await POST(req({ nome: "Clínica Sol", modelo_id: MODELO, agencia_id: OUTRA }));
    expect(r.status).toBe(201);
    expect(lerAgenciaDaSessao).toHaveBeenCalledWith(expect.anything(), USER, AGENCIA);
    expect(rpc).toHaveBeenCalledWith(
      "fn_agencia_criar_empresa",
      expect.objectContaining({ p_actor: USER, p_agencia: AGENCIA, p_modelo: MODELO }),
    );
    expect(copiarModelo).toHaveBeenCalledWith(expect.anything(), { origem: MODELO, destino: NOVA, autor: USER });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "agencia.empresa_criada", organizationId: NOVA }));
    expect((await r.json()).data).toMatchObject({ id: NOVA, nome: "Clínica Sol", copia: RESUMO, convite: null });
    expect(issueInvite).not.toHaveBeenCalled();
  });

  it("com e-mail do dono, convida como admin da empresa nova", async () => {
    const r = await POST(req({ nome: "Clínica Sol", modelo_id: MODELO, dono_email: "Dono@Exemplo.test" }));
    expect(r.status).toBe(201);
    expect(issueInvite).toHaveBeenCalledWith(
      expect.objectContaining({ email: "dono@exemplo.test", role: "admin", organizationId: NOVA, inviteId: "inv" }),
    );
    expect((await r.json()).data.convite).toEqual({ email: "dono@exemplo.test", enviado: false });
    // Lote 6: a linha do convite é gravada, com o mesmo id assinado no token.
    expect(gravarConvite).toHaveBeenCalledWith(
      expect.objectContaining({ id: "inv", organization_id: NOVA, email: "dono@exemplo.test", role: "admin" }),
      expect.objectContaining({ onConflict: "id", ignoreDuplicates: true }),
    );
  });

  it("e-mail enviado mas linha do convite não gravada: o convite conta como não enviado", async () => {
    vi.mocked(issueInvite).mockResolvedValue({
      email: "dono@exemplo.test",
      invite_id: "inv",
      expires_at: "2026-11-13T00:00:00.000Z",
      email_dispatched: true,
      accept_url: "http://localhost/team/accept-invite/x",
    } as never);
    gravarConvite.mockResolvedValue({ error: { message: "falhou" } });
    const r = await POST(req({ nome: "Clínica Sol", modelo_id: MODELO, dono_email: "dono@exemplo.test" }));
    expect(r.status).toBe(201);
    expect((await r.json()).data.convite).toEqual({ email: "dono@exemplo.test", enviado: false });
  });

  it("cópia que falha apaga a empresa nova e não audita criação", async () => {
    vi.mocked(copiarModelo).mockRejectedValue(new Error("gravação de etapas falhou"));
    const r = await POST(req({ nome: "Clínica Sol", modelo_id: MODELO }));
    expect(r.status).toBe(500);
    expect((await r.json()).error.code).toBe("copia_falhou");
    expect(apagar).toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("modelo de fora da agência vira 422 com o motivo", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "modelo_invalido", code: "22023" } });
    const r = await POST(req({ nome: "Clínica Sol", modelo_id: MODELO }));
    expect(r.status).toBe(422);
    expect((await r.json()).error.code).toBe("modelo_invalido");
    expect(copiarModelo).not.toHaveBeenCalled();
  });

  it("modelo em que a pessoa não tem acesso vira 403 com o motivo, sem copiar nada", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "modelo_sem_acesso", code: "42501" } });
    const r = await POST(req({ nome: "Clínica Sol", modelo_id: MODELO }));
    expect(r.status).toBe(403);
    const corpo = await r.json();
    expect(corpo.error.code).toBe("modelo_sem_acesso");
    expect(corpo.error.message).toBe("Você não tem acesso a essa empresa. Entre nela pelo painel ou escolha outro modelo.");
    expect(copiarModelo).not.toHaveBeenCalled();
  });

  it("corpo sem nome é recusado antes do banco", async () => {
    const r = await POST(req({ nome: " ", modelo_id: MODELO }));
    expect(r.status).toBe(422);
    expect(rpc).not.toHaveBeenCalled();
  });
});
