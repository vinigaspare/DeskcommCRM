import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const atualizado = vi.fn();
const audit = vi.fn();
const requireRole = vi.fn();
const moduloLigado = vi.fn();
const filtrosDosSetores = vi.fn();
let setoresDaOrg: Array<{ id: string }> = [];

vi.mock("@/lib/auth/require-role", () => ({ requireRole: (...a: unknown[]) => requireRole(...a) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: (...a: unknown[]) => moduloLigado(...a) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      if (tabela === "attendant_sectors") {
        return {
          select: () => ({
            eq: (coluna: string, valor: string) => {
              filtrosDosSetores(coluna, valor);
              return { in: async () => ({ data: setoresDaOrg, error: null }) };
            },
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { settings: { csat: { ativo: true } } }, error: null }),
          }),
        }),
        update: (patch: unknown) => ({
          eq: async (coluna: string, valor: string) => {
            atualizado(patch, coluna, valor);
            return { error: null };
          },
        }),
      };
    },
    // Mescla de primeiro nível (migration 9971): o que vai ao banco é só a
    // chave que a tela muda; as outras ficam onde estão.
    rpc: async (_nome: string, args: { p_org: string; p_patch: Record<string, unknown>; p_remover: string[] }) => {
      atualizado({ settings: args.p_patch, remover: args.p_remover }, "id", args.p_org);
      return { data: args.p_patch, error: null };
    },
  }),
}));

import { GET, PATCH } from "./route";

const ORG = "11111111-1111-4111-8111-111111111111";
const SETOR = "22222222-2222-4222-8222-222222222222";
const corpo = {
  ativo: true,
  mensagem: "Com qual setor?",
  opcoes: [{ numero: 1, setor_id: SETOR }],
  mensagem_invalida: "Não entendi.",
};
const req = (b: unknown) =>
  new NextRequest("http://localhost/api/v1/settings/menu-filas", {
    method: "PATCH",
    body: JSON.stringify(b),
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  vi.clearAllMocks();
  moduloLigado.mockResolvedValue(true);
  setoresDaOrg = [{ id: SETOR }];
  requireRole.mockResolvedValue({ ok: true, org: { orgId: ORG }, user: { id: "u", idioma: "pt-BR" } });
});

describe("/api/v1/settings/menu-filas", () => {
  it("com o módulo desligado as duas rotas não existem", async () => {
    moduloLigado.mockResolvedValue(false);
    expect((await GET()).status).toBe(404);
    expect((await PATCH(req(corpo))).status).toBe(404);
    expect(requireRole).not.toHaveBeenCalled();
    expect(atualizado).not.toHaveBeenCalled();
  });

  it("grava sem apagar as outras chaves, confere o setor na organização da sessão, e audita", async () => {
    const res = await PATCH(req(corpo));
    expect(res.status).toBe(200);
    expect(filtrosDosSetores).toHaveBeenCalledWith("organization_id", ORG);
    expect(atualizado).toHaveBeenCalledWith(
      { settings: { menu_filas: corpo }, remover: [] },
      "id",
      ORG,
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "settings.menu_filas_updated", organizationId: ORG, metadata: { ativo: true, opcoes: 1 } }),
    );
  });

  it("setor de outra empresa é recusado, sem gravar", async () => {
    setoresDaOrg = [];
    const res = await PATCH(req(corpo));
    expect(res.status).toBe(422);
    expect(atualizado).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("ligar sem as mensagens é recusado", async () => {
    const res = await PATCH(req({ ...corpo, mensagem: " " }));
    expect(res.status).toBe(422);
    expect(atualizado).not.toHaveBeenCalled();
  });
});
