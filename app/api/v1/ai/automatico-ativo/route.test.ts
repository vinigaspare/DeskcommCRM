/**
 * A Fila precisa deste fato para qualquer papel que a enxerga. Se quem só lê levar
 * 403, a lista filtra por `aguardando` e a contagem do servidor soma `automatico`:
 * a aba diz 1 e a lista vem vazia numa empresa sem agente.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireRole, agentes } = vi.hoisted(() => ({
  requireRole: vi.fn(),
  agentes: { linhas: [] as unknown[] },
}));

vi.mock("@/lib/auth/require-role", () => ({ requireRole }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ is: async () => ({ data: agentes.linhas, error: null }) }) }),
    }),
  }),
}));

import { GET } from "./route";
import type { NextRequest } from "next/server";

const chamar = () => GET({} as NextRequest);

beforeEach(() => {
  requireRole.mockReset();
  requireRole.mockImplementation(async (minimo: string) => ({ ok: minimo === "viewer", org: { orgId: "o1" }, response: new Response(null, { status: 403 }) }));
  agentes.linhas = [];
});

describe("GET /api/v1/ai/automatico-ativo", () => {
  it("quem só lê recebe a resposta, e só o booleano", async () => {
    const r = await chamar();
    expect(r.status).toBe(200);
    expect((await r.json()).data).toEqual({ ativo: false });
  });

  it("agente no ar responde que há automático", async () => {
    agentes.linhas = [{ kind: "ai", is_active: true, paused_at: null, published_version_id: "v1", archived_at: null }];
    const r = await chamar();
    expect((await r.json()).data).toEqual({ ativo: true });
  });
});
