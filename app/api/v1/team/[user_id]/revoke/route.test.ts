import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { requireRole } from "@/lib/auth/require-role";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { registrarTrocaDeComando } from "@/lib/inbox/atividade-de-comando";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({
  requireSupportWrite: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  audit: vi.fn(async () => undefined),
}));
vi.mock("@/lib/inbox/atividade-de-comando", () => ({
  registrarTrocaDeComando: vi.fn(async () => undefined),
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const ALVO = "33333333-3333-4333-8333-333333333333";

let ultimoUpdate: Record<string, unknown> | null = null;
let filtroDeAgencia: { coluna: string; valor: unknown } | null = null;
let pushApagado: { tabela: string; filtros: Array<[string, unknown]> } | null = null;
let tokensRevogados: { valores: Record<string, unknown>; filtros: Array<[string, unknown]> } | null = null;

function mockAdmin(inscricoesApagadas = 0, tokens: Array<{ id: string; tipo: string }> = []) {
  pushApagado = null;
  tokensRevogados = null;
  vi.mocked(createAdminClient).mockReturnValue({
    from: (tabela: string) => ({
      update: (valores: Record<string, unknown>) => {
        const filtros: Array<[string, unknown]> = [];
        tokensRevogados = { valores, filtros: [["tabela", tabela], ...filtros] };
        const q = {
          eq: (c: string, v: unknown) => {
            tokensRevogados!.filtros.push(["eq:" + c, v]);
            return q;
          },
          is: (c: string, v: unknown) => {
            tokensRevogados!.filtros.push(["is:" + c, v]);
            return q;
          },
          or: (expr: string) => {
            tokensRevogados!.filtros.push(["or", expr]);
            return q;
          },
          select: async () => ({ data: tokens, error: null }),
        };
        return q;
      },
      delete: () => {
        const filtros: Array<[string, unknown]> = [];
        pushApagado = { tabela, filtros };
        const q = {
          eq: (c: string, v: unknown) => {
            filtros.push([c, v]);
            return q;
          },
          then: (resolve: (r: unknown) => void) => resolve({ count: inscricoesApagadas, error: null }),
        };
        return q;
      },
    }),
  } as never);
}

interface MockBancoOpts {
  membro: unknown;
  conversasAbertas?: Array<{ id: string; contact_id: string | null }>;
  adminCount?: number;
}

function mockBanco(opts: MockBancoOpts) {
  ultimoUpdate = null;
  filtroDeAgencia = null;
  const update = vi.fn((valores: Record<string, unknown>) => {
    ultimoUpdate = valores;
    return { eq: vi.fn(async () => ({ error: null })) };
  });

  vi.mocked(createClient).mockResolvedValue({
    from: (table: string) => {
      if (table === "conversations") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: async () => ({ data: opts.conversasAbertas ?? [], error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: (_cols: string, headOpts?: { count?: string; head?: boolean }) => {
          if (headOpts?.head) {
            return {
              eq: () => ({
                eq: () => ({
                  // Admin que não veio da agência só conta com os seus iguais.
                  eq: (coluna: string, valor: unknown) => {
                    filtroDeAgencia = { coluna, valor };
                    return { is: async () => ({ count: opts.adminCount ?? 2, error: null }) };
                  },
                  is: async () => ({ count: opts.adminCount ?? 2, error: null }),
                }),
              }),
            };
          }
          return {
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: opts.membro, error: null }),
              }),
            }),
          };
        },
        update,
      };
    },
  } as never);
}

function pedido() {
  return new NextRequest("http://localhost/api/v1/team/x/revoke", { method: "POST" });
}
const ctx = { params: Promise.resolve({ user_id: ALVO }) };

beforeEach(() => {
  vi.clearAllMocks();
  mockAdmin();
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: ADMIN, idioma: "pt-BR" },
    org: { orgId: ORG, role: "admin" },
  } as never);
});

describe("revogar membro", () => {
  it("revoga o membro e carimba revoked_at", async () => {
    mockBanco({ membro: { id: "m1", user_id: ALVO, role: "agent", revoked_at: null } });
    const { POST } = await import("./route");

    const res = await POST(pedido(), ctx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.user_id).toBe(ALVO);
    expect(ultimoUpdate).toHaveProperty("revoked_at");
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "member.revoked",
        actorUserId: ADMIN,
        resourceId: "m1",
      }),
    );
  });

  it("libera e audita conversas abertas atribuídas a quem sai (#1562)", async () => {
    mockBanco({
      membro: { id: "m1", user_id: ALVO, role: "agent", revoked_at: null },
      conversasAbertas: [
        { id: "c1", contact_id: "ct1" },
        { id: "c2", contact_id: "ct2" },
      ],
    });
    const { POST } = await import("./route");

    const res = await POST(pedido(), ctx);
    expect(res.status).toBe(200);

    // Linha do tempo emitida para cada conversa liberada
    expect(registrarTrocaDeComando).toHaveBeenCalledTimes(2);
    expect(registrarTrocaDeComando).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: "c1",
        contactId: "ct1",
        tipo: "conversation_released",
      }),
    );
    expect(registrarTrocaDeComando).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: "c2",
        contactId: "ct2",
        tipo: "conversation_released",
      }),
    );

    // Auditoria de liberação de conversa para cada uma
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "conversation.released",
        resourceId: "c1",
        metadata: { reason: "member_revoked", target_user_id: ALVO },
      }),
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "conversation.released",
        resourceId: "c2",
        metadata: { reason: "member_revoked", target_user_id: ALVO },
      }),
    );

    // Auditoria de membro revogado registra quantas conversas foram soltas
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "member.revoked",
        metadata: expect.objectContaining({
          target_user_id: ALVO,
          released_conversations_count: 2,
        }),
      }),
    );
  });

  it("revogar apaga as inscrições de push do membro nesta organização, com audit", async () => {
    mockBanco({ membro: { id: "m1", user_id: ALVO, role: "agent", revoked_at: null } });
    mockAdmin(2);
    const { POST } = await import("./route");

    const res = await POST(pedido(), ctx);
    expect(res.status).toBe(200);
    expect(pushApagado).toEqual({
      tabela: "push_subscriptions",
      filtros: [
        ["organization_id", ORG],
        ["user_id", ALVO],
      ],
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "member.revoked",
        metadata: expect.objectContaining({ removed_push_subscriptions_count: 2 }),
      }),
    );
  });

  it("revogar o membro revoga os tokens de MCP dele, na organização da sessão, com audit", async () => {
    mockBanco({ membro: { id: "m1", user_id: ALVO, role: "agent", revoked_at: null } });
    mockAdmin(0, [
      { id: "t-uso", tipo: "uso" },
      { id: "t-impl", tipo: "implantacao" },
    ]);
    const { POST } = await import("./route");

    const res = await POST(pedido(), ctx);
    expect(res.status).toBe(200);
    expect(tokensRevogados?.valores).toEqual({ revoked_at: expect.any(String), revoked_by: ADMIN });
    expect(tokensRevogados?.filtros).toEqual([
      ["tabela", "api_tokens"],
      ["eq:organization_id", ORG],
      ["is:revoked_at", null],
      ["or", `and(tipo.eq.uso,user_id.eq.${ALVO}),and(tipo.eq.implantacao,created_by.eq.${ALVO})`],
    ]);
    for (const [id, tipo] of [
      ["t-uso", "uso"],
      ["t-impl", "implantacao"],
    ]) {
      expect(audit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "token.revoked",
          organizationId: ORG,
          resourceId: id,
          metadata: { tipo, reason: "member_revoked", target_user_id: ALVO },
        }),
      );
    }
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "member.revoked",
        metadata: expect.objectContaining({ revoked_tokens_count: 2 }),
      }),
    );
  });

  it("idempotência: membro já revogado devolve sucesso imediato sem tocar em nada", async () => {
    mockBanco({ membro: { id: "m1", user_id: ALVO, role: "agent", revoked_at: "2026-09-10T12:00:00Z" } });
    const { POST } = await import("./route");

    const res = await POST(pedido(), ctx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.already_revoked).toBe(true);
    expect(ultimoUpdate).toBeNull();
    expect(registrarTrocaDeComando).not.toHaveBeenCalled();
    expect(pushApagado).toBeNull();
    expect(tokensRevogados).toBeNull();
  });

  it("não permite revogar a si mesmo", async () => {
    const { POST } = await import("./route");
    const selfCtx = { params: Promise.resolve({ user_id: ADMIN }) };

    const res = await POST(pedido(), selfCtx);
    expect(res.status).toBe(409);
  });

  it("admin que não veio da agência só conta com os seus iguais", async () => {
    mockBanco({
      membro: { id: "m1", user_id: ALVO, role: "admin", revoked_at: null, via_agencia: false },
      adminCount: 1,
    });
    const { POST } = await import("./route");

    const res = await POST(pedido(), ctx);
    expect(res.status).toBe(409);
    expect(filtroDeAgencia).toEqual({ coluna: "via_agencia", valor: false });
  });

  it("admin que veio da agência conta com todos", async () => {
    mockBanco({
      membro: { id: "m1", user_id: ALVO, role: "admin", revoked_at: null, via_agencia: true },
      adminCount: 2,
    });
    const { POST } = await import("./route");

    const res = await POST(pedido(), ctx);
    expect(res.status).toBe(200);
    expect(filtroDeAgencia).toBeNull();
  });

  it("não permite revogar o último admin", async () => {
    mockBanco({
      membro: { id: "m1", user_id: ALVO, role: "admin", revoked_at: null },
      adminCount: 1,
    });
    const { POST } = await import("./route");

    const res = await POST(pedido(), ctx);
    expect(res.status).toBe(409);
  });
});
