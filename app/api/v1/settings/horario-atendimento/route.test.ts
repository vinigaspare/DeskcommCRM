import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const atualizado = vi.fn();
const audit = vi.fn();
const requireRole = vi.fn();

vi.mock("@/lib/auth/require-role", () => ({ requireRole: (...a: unknown[]) => requireRole(...a) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { settings: { routing: { mode: "load" }, csat: { ativo: true } } }, error: null }),
        }),
      }),
      update: (patch: unknown) => ({
        eq: async (coluna: string, valor: string) => {
          atualizado(patch, coluna, valor);
          return { error: null };
        },
      }),
    }),
    // Mescla de primeiro nível (migration 9971): o que vai ao banco é só a
    // chave que a tela muda; as outras ficam onde estão.
    rpc: async (_nome: string, args: { p_org: string; p_patch: Record<string, unknown>; p_remover: string[] }) => {
      atualizado({ settings: args.p_patch, remover: args.p_remover }, "id", args.p_org);
      return { data: args.p_patch, error: null };
    },
  }),
}));

import { PATCH } from "./route";

const ORG = "11111111-1111-4111-8111-111111111111";
const COMERCIAL = { inicio: "08:00", fim: "18:00" };
const corpo = { ativo: true, dias: [null, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, null], texto: "Voltamos às 8h" };
const req = (b: unknown) =>
  new NextRequest("http://localhost/api/v1/settings/horario-atendimento", {
    method: "PATCH",
    body: JSON.stringify(b),
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  vi.clearAllMocks();
  requireRole.mockResolvedValue({ ok: true, org: { orgId: ORG }, user: { id: "u", idioma: "pt-BR" } });
});

describe("PATCH /api/v1/settings/horario-atendimento", () => {
  it("grava sem apagar as outras chaves de settings, na organização da sessão, e audita", async () => {
    const res = await PATCH(req(corpo));
    expect(res.status).toBe(200);
    expect(atualizado).toHaveBeenCalledWith(
      { settings: { horario_atendimento: corpo }, remover: [] },
      "id",
      ORG,
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "settings.horario_atendimento_updated",
        organizationId: ORG,
        metadata: { ativo: true, dias_abertos: 5 },
      }),
    );
  });

  it("recusa ligar com texto vazio e explica, sem gravar nem auditar", async () => {
    const res = await PATCH(req({ ...corpo, texto: "  " }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.message).toContain("texto");
    expect(atualizado).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("exige gerente: quem não passa no papel não grava", async () => {
    requireRole.mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) });
    const res = await PATCH(req(corpo));
    expect(res.status).toBe(403);
    expect(requireRole).toHaveBeenCalledWith("manager", expect.anything());
    expect(atualizado).not.toHaveBeenCalled();
  });
});
