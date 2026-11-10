/**
 * O retorno da autorização da Nuvemshop só grava a loja na empresa de quem
 * iniciou, no navegador de quem iniciou; e a loja fica numa empresa só.
 *
 * - Sem o cookie de vínculo (outro navegador), o retorno recusa antes de queimar
 *   o nonce e antes de trocar o código.
 * - Com a loja ligada em outra empresa, a conexão é recusada e nada é gravado.
 * - Com a loja desligada em outra empresa, a loja é liberada lá e gravada aqui.
 *
 * Nada fala com a Nuvemshop: a troca do código e o cliente da API são dublados.
 */
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SEGREDO = "um-segredo-de-instalacao-bem-comprido";

const fake = vi.hoisted(() => ({
  trocas: 0,
  nonces: 0,
  upserts: [] as Record<string, unknown>[],
  liberadas: [] as Record<string, unknown>[],
  outras: [] as Array<{ id: string; organization_id: string; status: string; store_metadata: Record<string, unknown> }>,
}));

vi.mock("@/lib/env", () => ({
  env: { INTERNAL_SECRET: "um-segredo-de-instalacao-bem-comprido", NEXT_PUBLIC_APP_URL: "http://localhost:3000" },
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/impersonate/support", () => ({ supportCallbackWriteAllowed: async () => true }));
vi.mock("@/lib/nuvemshop/config", () => ({
  getConfig: () => ({ clientSecret: "local" }),
  SUBSCRIBED_EVENTS: [],
  eventToSlug: () => "x",
}));
vi.mock("@/lib/nuvemshop/oauth", () => ({
  exchangeCodeForToken: async () => {
    fake.trocas += 1;
    return { ok: true, accessToken: "local", storeId: "777", scope: "read_orders" };
  },
}));
vi.mock("@/lib/nuvemshop/api-client", () => ({ NuvemshopApiClient: class {} }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async () => ({ data: "\\x00", error: null }),
    from: (tabela: string) => ({
      insert: async () => {
        if (tabela === "calendar_oauth_nonces") fake.nonces += 1;
        return { error: null };
      },
      upsert: (linha: Record<string, unknown>) => {
        fake.upserts.push(linha);
        const resultado = { data: { id: randomUUID() }, error: null };
        return Object.assign(Promise.resolve(resultado), { select: () => ({ single: async () => resultado }) });
      },
      update: (patch: Record<string, unknown>) => ({
        eq: () => ({
          eq: async () => {
            if ("store_metadata" in patch) fake.liberadas.push(patch);
            return { error: null };
          },
        }),
      }),
      select: () => {
        const q = { eq: () => q, neq: () => q, limit: async () => ({ data: fake.outras, error: null }) };
        return q;
      },
    }),
  }),
}));

beforeEach(() => {
  fake.trocas = 0;
  fake.nonces = 0;
  fake.upserts = [];
  fake.liberadas = [];
  fake.outras = [];
});

async function voltar(comCookie: boolean) {
  const { issueState, verifyState } = await import("@/lib/nuvemshop/state");
  const { assinarVinculo, NOME_DO_VINCULO } = await import("@/lib/agenda/google/vinculo");
  const { GET } = await import("@/app/api/v1/integrations/nuvemshop/callback/route");
  const org = randomUUID();
  const state = issueState(org, { userId: randomUUID(), authSessionId: randomUUID() });
  const headers: Record<string, string> = comCookie
    ? { cookie: `${NOME_DO_VINCULO}=${assinarVinculo(verifyState(state)!.nonce, SEGREDO)}` }
    : {};
  const res = await GET(
    new NextRequest(`http://localhost/api/v1/integrations/nuvemshop/callback?code=c&state=${encodeURIComponent(state)}`, { headers }),
  );
  return { org, local: res.headers.get("location") ?? "" };
}

describe("retorno da Nuvemshop", () => {
  it("sem o cookie de vínculo do navegador que iniciou, recusa sem queimar o nonce nem trocar o código", async () => {
    const { local } = await voltar(false);
    expect(local).toContain("error=navegador_diferente");
    expect(fake.nonces).toBe(0);
    expect(fake.trocas).toBe(0);
    expect(fake.upserts).toHaveLength(0);
  });

  it("com o vínculo, grava a loja na empresa do state", async () => {
    const { org, local } = await voltar(true);
    expect(local).toContain("ok=1");
    expect(fake.upserts).toEqual([expect.objectContaining({ organization_id: org, store_metadata: { store_id: "777" } })]);
  });

  it("loja ligada em outra empresa: recusa e não grava", async () => {
    fake.outras = [{ id: "x", organization_id: randomUUID(), status: "healthy", store_metadata: { store_id: "777" } }];
    const { local } = await voltar(true);
    expect(local).toContain("error=loja_em_outra_empresa");
    expect(fake.upserts).toHaveLength(0);
    expect(fake.liberadas).toHaveLength(0);
  });

  it("loja desligada em outra empresa: é liberada lá, sem apagar a linha, e gravada aqui", async () => {
    fake.outras = [{ id: "x", organization_id: randomUUID(), status: "disconnected", store_metadata: { store_id: "777", nome: "Loja" } }];
    const { local } = await voltar(true);
    expect(local).toContain("ok=1");
    expect(fake.liberadas).toEqual([{ store_metadata: { nome: "Loja", store_id_anterior: "777" } }]);
    expect(fake.upserts).toHaveLength(1);
  });
});
