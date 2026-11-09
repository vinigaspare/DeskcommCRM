// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A parada do chat do site (migration 9949) vista e desfeita pela equipe.
 *
 * GET: quem enxerga a conversa lê se o chat do site está parado.
 * DELETE: só gerente ou admin reabre; limpa `parado_em` da conversa, na
 * organização da sessão, e audita `site_chat.visitor_unstopped`. O suporte em
 * leitura é barrado antes do efeito.
 */

const deps = vi.hoisted(() => ({
  papel: "manager" as string,
  support: vi.fn(),
  audit: vi.fn(),
  conversaVisivel: true,
  linhas: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/auth/require-role", async () => {
  const { roleAtLeast } = await import("@/lib/auth/types");
  const { fail } = await import("@/lib/api/wrappers");
  return {
    requireRole: vi.fn(async (min: string) =>
      roleAtLeast(deps.papel as never, min as never)
        ? { ok: true, user: { id: "f6000000-0000-4000-8000-0000000000b9", idioma: "pt-BR" }, org: { orgId: ORG } }
        : { ok: false, response: fail("forbidden_role", "papel insuficiente", 403) },
    ),
  };
});
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: deps.support }));
vi.mock("@/lib/audit", () => ({ audit: deps.audit }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: deps.conversaVisivel ? { id: CONV } : null, error: null }),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      if (tabela !== "site_chat_visitors") throw new Error(`tabela inesperada: ${tabela}`);
      const filtros: Array<(l: Record<string, unknown>) => boolean> = [];
      let novo: Record<string, unknown> | null = null;
      const alvo = () => deps.linhas.filter((l) => filtros.every((f) => f(l)));
      const q = {
        select: () => q,
        update: (v: Record<string, unknown>) => ((novo = v), q),
        eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
        not: (c: string, _op: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) !== v), q),
        order: () => q,
        limit: async () => ({ data: alvo(), error: null }),
        then: (ok: (r: { data: unknown; error: null }) => unknown) => {
          const linhas = alvo();
          if (novo) for (const l of linhas) Object.assign(l, novo);
          return Promise.resolve({ data: linhas.map((l) => ({ id: l.id })), error: null }).then(ok);
        },
      };
      return q;
    },
  }),
}));

const ORG = "f6000000-0000-4000-8000-0000000000b1";
const CONV = "f6000000-0000-4000-8000-0000000000b2";
const OUTRA_ORG = "f6000000-0000-4000-8000-0000000000b3";

import { DELETE, GET } from "./route";

const ctx = { params: Promise.resolve({ id: CONV }) };
const pedido = (metodo: string) => new Request(`http://localhost/api/v1/conversations/${CONV}/parada-do-site`, { method: metodo });

beforeEach(() => {
  vi.clearAllMocks();
  deps.support.mockResolvedValue(null);
  deps.papel = "manager";
  deps.conversaVisivel = true;
  deps.linhas = [
    { id: "v1", organization_id: ORG, conversation_id: CONV, parado_em: "2026-11-09T12:00:00Z" },
    { id: "v2", organization_id: OUTRA_ORG, conversation_id: CONV, parado_em: "2026-11-09T12:00:00Z" },
  ];
});

describe("GET: a parada aparece para quem enxerga a conversa", () => {
  it("o atendente lê que o chat do site está parado", async () => {
    deps.papel = "agent";
    const res = await GET(pedido("GET") as never, ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ parado_em: "2026-11-09T12:00:00Z" });
  });

  it("conversa fora do alcance da sessão é 404, sem ler a parada", async () => {
    deps.conversaVisivel = false;
    const res = await GET(pedido("GET") as never, ctx);
    expect(res.status).toBe(404);
  });
});

describe("DELETE: reabrir é de gerente ou admin", () => {
  it.each(["viewer", "agent"])("%s é recusado e a parada fica", async (papel) => {
    deps.papel = papel;
    const res = await DELETE(pedido("DELETE") as never, ctx);
    expect(res.status).toBe(403);
    expect(deps.linhas[0]!.parado_em).not.toBeNull();
    expect(deps.audit).not.toHaveBeenCalled();
  });

  it.each(["manager", "admin"])("%s reabre: limpa só a parada da própria organização e audita", async (papel) => {
    deps.papel = papel;
    const res = await DELETE(pedido("DELETE") as never, ctx);
    expect(res.status).toBe(200);
    expect(deps.linhas[0]!.parado_em).toBeNull();
    expect(deps.linhas[1]!.parado_em).not.toBeNull();
    expect(deps.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "site_chat.visitor_unstopped", organizationId: ORG, resourceId: CONV }),
    );
  });

  it("o suporte em leitura é barrado antes do efeito", async () => {
    deps.support.mockResolvedValue(new Response(null, { status: 403 }));
    const res = await DELETE(pedido("DELETE") as never, ctx);
    expect(res.status).toBe(403);
    expect(deps.linhas[0]!.parado_em).not.toBeNull();
  });

  it("sem parada, 404 e nada auditado", async () => {
    deps.linhas[0]!.parado_em = null;
    const res = await DELETE(pedido("DELETE") as never, ctx);
    expect(res.status).toBe(404);
    expect(deps.audit).not.toHaveBeenCalled();
  });
});
