/**
 * O retorno do login do Instagram só vale no navegador que iniciou e uma vez só.
 *
 * O `conectar` grava um cookie de vínculo (assinado sobre o nonce do `state`) no
 * caminho do retorno. Sem ele, o retorno recusa antes de queimar o nonce e antes
 * de trocar o código; com ele, o nonce é queimado e o mesmo `state` na segunda
 * volta é recusado sem nova troca. Nada fala com a Meta: a troca é dublada.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SEGREDO = "segredo-interno-de-teste-com-tamanho";

const fake = vi.hoisted(() => ({ nonces: new Set<string>(), trocas: 0, inseridos: 0 }));

vi.mock("@/lib/env", () => ({
  env: { INTERNAL_SECRET: "segredo-interno-de-teste-com-tamanho", NEXT_PUBLIC_APP_URL: "http://localhost:3000", META_WEBHOOK_BASE_URL: "" },
}));
vi.mock("@/lib/instalacao/config", () => ({
  valorDaInstalacao: vi.fn(async (chave: string) => ({
    valor: chave === "INSTAGRAM_APP_ID" ? "app-ficticio" : chave === "INSTAGRAM_APP_SECRET" ? "segredo-ficticio" : null,
    fonte: "banco",
  })),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({
  supportCallbackWriteAllowed: async () => true,
  requireSupportWrite: async () => null,
  authenticatedSessionId: async () => "33333333-3333-4333-8333-333333333333",
}));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: { id: "22222222-2222-4222-8222-222222222222", idioma: "pt-BR" },
    org: { orgId: "11111111-1111-4111-8111-111111111111" },
  }),
}));
vi.mock("@/lib/channels/instagram/api", () => ({
  trocarCodigo: async () => {
    fake.trocas += 1;
    throw new Error("troca dublada");
  },
  tokenDeLongaDuracao: vi.fn(),
  lerConta: vi.fn(),
  assinarConta: vi.fn(),
  urlDeAutorizacao: (_app: string, retorno: string, state: string) =>
    `https://autorizacao.example.test/?redirect_uri=${encodeURIComponent(retorno)}&state=${encodeURIComponent(state)}`,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => ({
      insert: async (linha: { nonce: string }) => {
        if (tabela !== "calendar_oauth_nonces") return { error: null };
        fake.inseridos += 1;
        if (fake.nonces.has(linha.nonce)) return { error: { code: "23505", message: "duplicate key" } };
        fake.nonces.add(linha.nonce);
        return { error: null };
      },
    }),
  }),
}));

import { NOME_DO_VINCULO } from "@/lib/agenda/google/vinculo";
import { assinarEstado, lerEstado, vinculoDoLogin } from "@/lib/channels/instagram/app";

beforeEach(() => {
  fake.nonces.clear();
  fake.trocas = 0;
  fake.inseridos = 0;
});

const ORG = "11111111-1111-4111-8111-111111111111";
const PESSOA = "22222222-2222-4222-8222-222222222222";

async function voltar(state: string, cookie?: string) {
  const { GET } = await import("@/app/api/v1/canal-instagram/retorno/route");
  const res = await GET(
    new NextRequest(`http://localhost:3000/api/v1/canal-instagram/retorno?code=c&state=${encodeURIComponent(state)}`, {
      headers: cookie ? { cookie: `${NOME_DO_VINCULO}=${cookie}` } : {},
    }),
  );
  return new URL(res.headers.get("location")!);
}

describe("retorno do login do Instagram", () => {
  const state = () => assinarEstado({ org: ORG, usuario: PESSOA, volta: "http://localhost:3000/app/settings/instagram" });

  it("sem o cookie de vínculo, recusa sem queimar o nonce nem trocar o código", async () => {
    const destino = await voltar(state());
    expect(destino.searchParams.get("motivo")).toBe("navegador_diferente");
    expect(fake.inseridos).toBe(0);
    expect(fake.trocas).toBe(0);
  });

  it("com o cookie de outro state, recusa do mesmo jeito", async () => {
    const outro = lerEstado(state())!;
    const destino = await voltar(state(), vinculoDoLogin(outro.n));
    expect(destino.searchParams.get("motivo")).toBe("navegador_diferente");
    expect(fake.trocas).toBe(0);
  });

  it("no navegador que iniciou, troca uma vez; o mesmo state de novo é recusado sem nova troca", async () => {
    const s = state();
    const cookie = vinculoDoLogin(lerEstado(s)!.n);
    await voltar(s, cookie);
    expect(fake.trocas).toBe(1);
    const segunda = await voltar(s, cookie);
    expect(segunda.searchParams.get("motivo")).toBe("estado_invalido");
    expect(fake.trocas, "a segunda volta não pode chegar à troca do código").toBe(1);
  });

  it("o vínculo é o HMAC do nonce com o segredo do servidor", async () => {
    const { assinarVinculo } = await import("@/lib/agenda/google/vinculo");
    const n = lerEstado(state())!.n;
    expect(vinculoDoLogin(n)).toBe(assinarVinculo(n, SEGREDO));
  });

  it("o conectar grava o cookie de vínculo do state, só no caminho do retorno", async () => {
    const { GET } = await import("@/app/api/v1/canal-instagram/conectar/route");
    const res = await GET();
    const autorizacao = new URL(res.headers.get("location")!);
    const estado = lerEstado(autorizacao.searchParams.get("state")!)!;
    expect(estado).toMatchObject({ org: ORG, usuario: PESSOA, sessao: "33333333-3333-4333-8333-333333333333" });
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${NOME_DO_VINCULO}=${vinculoDoLogin(estado.n)}`);
    expect(cookie).toContain("Path=/api/v1/canal-instagram/retorno");
    expect(cookie).toContain("HttpOnly");
    expect(cookie.toLowerCase()).toContain("samesite=lax");
  });
});
