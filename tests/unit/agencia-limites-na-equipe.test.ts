/**
 * O limite do vínculo de agência mora no banco. Aqui se mede o que a tela de Equipe
 * recebe dele: recusa em português, sem auditar efeito que não houve, e a trava de
 * último admin contando só quem pode remover a agência.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/auth/cache-curto", () => ({ invalidarUsuario: vi.fn() }));
vi.mock("@/lib/audit", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  audit: vi.fn(async () => undefined),
}));

const { POST: revogar } = await import("@/app/api/v1/team/[user_id]/revoke/route");
const { POST: reativar } = await import("@/app/api/v1/team/[user_id]/reactivate/route");
const { changeMemberRole } = await import("@/app/api/v1/team/[user_id]/_shared");

const ORG = "11111111-1111-4111-8111-111111111111";
const ATOR = "22222222-2222-4222-8222-222222222222";
const ALVO = "33333333-3333-4333-8333-333333333333";

let filtrosDaContagem: [string, unknown][];

function banco(opcoes: {
  alvo: Record<string, unknown>;
  admins?: number;
  erroDaEscrita?: string;
}) {
  filtrosDaContagem = [];
  vi.mocked(createClient).mockResolvedValue({
    from: () => ({
      select: (_cols: string, o?: { count?: string }) => {
        if (o?.count) {
          const contagem = {
            eq: (coluna: string, valor: unknown) => {
              filtrosDaContagem.push([coluna, valor]);
              return contagem;
            },
            is: async () => ({ count: opcoes.admins ?? 2, error: null }),
          };
          return contagem;
        }
        const leitura = {
          eq: () => leitura,
          in: async () => ({ data: [], error: null }),
          maybeSingle: async () => ({ data: opcoes.alvo, error: null }),
        };
        return leitura;
      },
      update: () => ({
        eq: async () => ({ error: opcoes.erroDaEscrita ? { message: opcoes.erroDaEscrita } : null }),
      }),
    }),
  } as never);
}

const ctx = { params: Promise.resolve({ user_id: ALVO }) };
const post = () => new NextRequest("http://localhost/x", { method: "POST" });
const patch = (role: string) =>
  new NextRequest("http://localhost/x", {
    method: "PATCH",
    body: JSON.stringify({ role }),
    headers: { "content-type": "application/json" },
  });

const dono = { id: "m1", user_id: ALVO, role: "admin", revoked_at: null, via_agencia: false };
const daAgencia = { id: "m1", user_id: ALVO, role: "admin", revoked_at: null, via_agencia: true };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: ATOR, idioma: "pt-BR" },
    org: { orgId: ORG, role: "admin" },
  } as never);
});

describe("quem entrou pela agência age sobre o dono", () => {
  it("revogar: 403 em português, sem auditar", async () => {
    banco({ alvo: dono, erroDaEscrita: "agencia_nao_age_sobre_o_dono" });
    const r = await revogar(post(), ctx);
    const corpo = await r.json();
    expect(r.status).toBe(403);
    expect(corpo.error.code).toBe("agencia_nao_age_sobre_o_dono");
    expect(corpo.error.message).toBe("Quem entrou pela agência não revoga nem rebaixa quem administra a empresa.");
    expect(audit).not.toHaveBeenCalled();
  });

  it("rebaixar: 403 em português, sem auditar", async () => {
    banco({ alvo: dono, erroDaEscrita: "agencia_nao_age_sobre_o_dono" });
    const r = await changeMemberRole(patch("viewer"), ctx);
    const corpo = await r.json();
    expect(r.status).toBe(403);
    expect(corpo.error.code).toBe("agencia_nao_age_sobre_o_dono");
    expect(audit).not.toHaveBeenCalled();
  });

  it("reativar colega da agência: 403 em português, sem auditar", async () => {
    banco({ alvo: { ...daAgencia, revoked_at: "2026-11-01T00:00:00Z" }, erroDaEscrita: "agencia_nao_reativa_vinculo_revogado" });
    const r = await reativar(post(), ctx);
    const corpo = await r.json();
    expect(r.status).toBe(403);
    expect(corpo.error.code).toBe("agencia_nao_reativa_vinculo_revogado");
    expect(audit).not.toHaveBeenCalled();
  });

  it("erro que não é este segue como 500", async () => {
    banco({ alvo: dono, erroDaEscrita: "outra coisa" });
    expect((await revogar(post(), ctx)).status).toBe(500);
  });
});

describe("a trava de último admin", () => {
  it("o último admin que não veio da agência não sai, mesmo com a agência dentro", async () => {
    banco({ alvo: dono, admins: 1 });
    expect((await revogar(post(), ctx)).status).toBe(409);
    expect(filtrosDaContagem).toContainEqual(["via_agencia", false]);

    banco({ alvo: dono, admins: 1 });
    expect((await changeMemberRole(patch("viewer"), ctx)).status).toBe(409);
    expect(filtrosDaContagem).toContainEqual(["via_agencia", false]);
  });

  it("para alvo da agência, todos os admins contam", async () => {
    banco({ alvo: daAgencia, admins: 2 });
    await changeMemberRole(patch("viewer"), ctx);
    expect(filtrosDaContagem).not.toContainEqual(["via_agencia", false]);
  });
});
