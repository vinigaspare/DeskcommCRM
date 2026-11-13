/**
 * O token de uso tem teto de 5 vivos por pessoa (migration 9971). Quem conta é
 * o gatilho `trg_teto_de_tokens_ativos`, que recusa com `PT409` e uma frase
 * própria; a rota da tela Assistente externo devolve 409 com a frase do banco,
 * verbatim. O comportamento do gatilho está em
 * `tests/invariants/lote6-papel-banco.test.ts`, contra Postgres real.
 */
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({
  role: vi.fn(),
  audit: vi.fn(),
  single: vi.fn(),
  inserido: [] as unknown[],
}));

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: deps.role }));
vi.mock("@/lib/audit", () => ({ audit: deps.audit }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: (linha: unknown) => {
        deps.inserido.push(linha);
        return { select: () => ({ single: deps.single }) };
      },
    }),
  }),
}));

import { POST } from "@/app/api/v1/mcp-tokens/route";

const FRASE_DO_BANCO =
  "Você já tem 5 tokens de uso ativos nesta empresa, que é o limite por pessoa. Revogue um que não esteja " +
  "mais em uso (Configurações → Assistente externo → Revogar) e tente criar outro.";

beforeEach(() => {
  vi.clearAllMocks();
  deps.inserido.length = 0;
  deps.role.mockResolvedValue({
    ok: true,
    user: { id: "fb610000-1111-4000-8000-0000000000c1", idioma: "pt-BR" },
    org: { orgId: "fb610000-0000-4000-8000-0000000000c1", role: "viewer" },
  });
});

it("o sexto token de uso da mesma pessoa volta 409 com a frase do banco, sem audit", async () => {
  deps.single.mockResolvedValue({ data: null, error: { code: "PT409", message: FRASE_DO_BANCO } });

  const res = await POST(
    new NextRequest("http://localhost/api/v1/mcp-tokens", {
      method: "POST",
      body: JSON.stringify({ tipo: "uso", nome: "meu notebook" }),
    }),
  );

  expect(res.status).toBe(409);
  const corpo = (await res.json()) as { error: { code: string; message: string } };
  expect(corpo.error).toEqual({ code: "api_token_teto_atingido", message: FRASE_DO_BANCO });
  expect(deps.inserido).toEqual([
    expect.objectContaining({ tipo: "uso", user_id: "fb610000-1111-4000-8000-0000000000c1" }),
  ]);
  expect(deps.audit).not.toHaveBeenCalled();
});
