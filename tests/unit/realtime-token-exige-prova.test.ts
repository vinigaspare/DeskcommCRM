import { beforeEach, describe, expect, it, vi } from "vitest";

const emDivida = vi.fn<() => Promise<boolean>>();

vi.mock("@/lib/auth/server", () => ({ mfaEmDivida: () => emDivida() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
      getSession: async () => ({ data: { session: { access_token: "t", expires_at: 1 } } }),
    },
  }),
}));

import { GET } from "@/app/api/v1/auth/realtime-token/route";

/**
 * O token entregue aqui fala direto com a REST. Sessão sem a prova do fator não o
 * recebe (migration 9927 e auditoria de 04/11/2026).
 */
describe("GET /auth/realtime-token", () => {
  beforeEach(() => emDivida.mockReset());

  it("recusa a sessão em dívida com o segundo fator", async () => {
    emDivida.mockResolvedValue(true);
    const res = await GET(new Request("http://x") as never);
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("mfa_required");
  });

  it("entrega o token a quem provou", async () => {
    emDivida.mockResolvedValue(false);
    const res = await GET(new Request("http://x") as never);
    expect(res.status).toBe(200);
    expect((await res.json()).data.access_token).toBe("t");
  });
});
