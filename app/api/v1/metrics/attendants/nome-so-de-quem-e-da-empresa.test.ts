/**
 * GET /api/v1/metrics/attendants: nome e e-mail só de quem é da empresa.
 *
 * O id do atendente vem de colunas da empresa, e o Auth responde por qualquer
 * conta da instalação. A rota só pergunta nome e e-mail ao Auth para quem tem
 * vínculo com a empresa ativa; o id de fora fica com nome e e-mail nulos.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { requireRole } from "@/lib/auth/require-role";
import type { AuthUser } from "@/lib/auth/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ isServiceRoleConfigured: () => true }));

const ORG_ID = "22222222-2222-4222-8222-222222222222";
const EU = "11111111-1111-4111-8111-111111111111";
const DA_EQUIPE = "33333333-3333-4333-8333-333333333333";
const DE_FORA = "44444444-4444-4444-8444-444444444444";

function permitido(): void {
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: EU, idioma: "pt-BR", organizations: [] } as unknown as AuthUser,
    org: { orgId: ORG_ID, name: "Org", role: "agent" },
  } as never);
}

function linha(userId: string) {
  return {
    user_id: userId,
    won: 0,
    lost: 0,
    conversations_handled: 1,
    avg_first_response_seconds: null,
    median_first_response_seconds: null,
    calls_answered: 1,
    call_seconds: 10,
  };
}

beforeEach(() => vi.clearAllMocks());

describe("nome do atendente só para quem é da empresa", () => {
  it("o id de fora da empresa não chega ao Auth e sai sem nome nem e-mail", async () => {
    permitido();
    vi.mocked(createClient).mockResolvedValue({
      rpc: () => Promise.resolve({ data: { funnel: [], attendants: [linha(DA_EQUIPE), linha(DE_FORA)] }, error: null }),
    } as never);

    const vinculos: Array<{ org: unknown; ids: unknown }> = [];
    const getUserById = vi.fn(async (id: string) => ({
      data: { user: { email: `${id.slice(0, 4)}@example.test`, user_metadata: { full_name: `Pessoa ${id.slice(0, 4)}` } } },
      error: null,
    }));
    vi.mocked(createAdminClient).mockReturnValue({
      from: (tabela: string) => {
        expect(tabela).toBe("user_organizations");
        const q = {
          org: null as unknown,
          select: () => q,
          eq: (_c: string, v: unknown) => ((q.org = v), q),
          in: (_c: string, ids: string[]) => {
            vinculos.push({ org: q.org, ids });
            return Promise.resolve({ data: ids.filter((i) => i === DA_EQUIPE).map((user_id) => ({ user_id })), error: null });
          },
        };
        return q;
      },
      auth: { admin: { getUserById } },
    } as never);

    const { GET } = await import("./route");
    const res = await GET(new NextRequest("http://localhost/api/v1/metrics/attendants"));
    expect(res.status).toBe(200);
    const corpo = ((await res.json()) as { data: { attendants: Array<{ user_id: string; name: unknown; email: unknown }> } }).data;

    expect(vinculos).toEqual([{ org: ORG_ID, ids: [DA_EQUIPE, DE_FORA] }]);
    expect(getUserById).toHaveBeenCalledTimes(1);
    expect(getUserById).toHaveBeenCalledWith(DA_EQUIPE);
    const porId = new Map(corpo.attendants.map((a) => [a.user_id, a]));
    expect(porId.get(DA_EQUIPE)).toMatchObject({ name: "Pessoa 3333", email: "3333@example.test" });
    expect(porId.get(DE_FORA)).toMatchObject({ name: null, email: null });
  });
});
