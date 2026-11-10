/**
 * GET /api/v1/reports/activities: o nome do autor só para quem é da empresa.
 *
 * O autor da atividade é uma coluna da empresa, e o Auth responde por qualquer
 * conta da instalação. A rota só pergunta o nome ao Auth para quem tem vínculo
 * com a empresa ativa; o id de fora fica no rótulo genérico, sem nome nem e-mail.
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
const DA_EQUIPE = "33333333-3333-4333-8333-333333333333";
const DE_FORA = "44444444-4444-4444-8444-444444444444";

beforeEach(() => vi.clearAllMocks());

describe("nome do autor só para quem é da empresa", () => {
  it("o autor de fora não chega ao Auth e o nome dele não sai na resposta", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ok: true,
      user: { id: DA_EQUIPE, idioma: "pt-BR", organizations: [] } as unknown as AuthUser,
      org: { orgId: ORG_ID, name: "Org", role: "viewer" },
    } as never);

    const bruto = {
      total: 2,
      by_actor: [
        { actor_kind: "user", user_id: DA_EQUIPE, agent_id: null, count: 1 },
        { actor_kind: "user", user_id: DE_FORA, agent_id: null, count: 1 },
      ],
      by_type: [],
      daily: [],
      items: [],
      items_truncated: false,
    };
    const pipelines = {
      select: () => pipelines,
      eq: () => pipelines,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
    };
    vi.mocked(createClient).mockResolvedValue({
      rpc: () => Promise.resolve({ data: bruto, error: null }),
      from: () => pipelines,
    } as never);

    const getUserById = vi.fn(async (id: string) => ({
      data: { user: { email: `${id.slice(0, 4)}@example.test`, user_metadata: { full_name: `Pessoa ${id.slice(0, 4)}` } } },
      error: null,
    }));
    const vinculos: unknown[] = [];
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
    const res = await GET(new NextRequest("http://localhost/api/v1/reports/activities"));
    expect(res.status).toBe(200);
    const texto = await res.text();

    expect(vinculos).toEqual([{ org: ORG_ID, ids: [DA_EQUIPE, DE_FORA] }]);
    expect(getUserById).toHaveBeenCalledTimes(1);
    expect(getUserById).toHaveBeenCalledWith(DA_EQUIPE);
    expect(texto).toContain("Pessoa 3333");
    expect(texto).not.toContain("Pessoa 4444");
    expect(texto).not.toContain("4444@example.test");
  });
});
