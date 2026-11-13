// @vitest-environment node
/**
 * A identidade da Meta das vendas de clique-para-WhatsApp: gravar uma página
 * NOVA exige a prova de posse com a conexão da Meta da própria empresa, e a
 * página não pode estar declarada por outra empresa. Apagar e manter a mesma
 * seguem livres. A pergunta à Graph é dublada (ver
 * `pagina-do-lead-ads-exige-posse.test.ts`).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  atual: {} as Record<string, unknown>,
  outras: [] as Array<{ id: string }>,
  posse: { ok: true } as { ok: true } | { ok: false; motivo: string },
  posseChamada: 0,
  gravado: null as Record<string, unknown> | null,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ supportWriteError: () => null }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: async () => ({ id: "user-1", support: null }),
  resolveActiveOrg: async () => ({ orgId: "org-1", role: "admin" }),
  mfaEmDivida: async () => false,
}));
vi.mock("@/lib/auth/pode-administrar-empresa", () => ({ podeAdministrarEmpresa: () => true }));
vi.mock("@/lib/plataformas-de-anuncio/meta/posse-da-pagina", () => ({
  empresaTemAcessoAPagina: async () => {
    fake.posseChamada += 1;
    return fake.posse;
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        neq: () => q,
        limit: async () => ({ data: fake.outras, error: null }),
        maybeSingle: async () => ({ data: { settings: { conversions: fake.atual } }, error: null }),
        update: (linha: Record<string, unknown>) => {
          fake.gravado = linha;
          return { eq: async () => ({ error: null }) };
        },
      };
      return q;
    },
    // Gravação por mescla de primeiro nível (migration 9971).
    rpc: async (_nome: string, args: { p_patch: Record<string, unknown> }) => {
      fake.gravado = { settings: args.p_patch };
      return { data: args.p_patch, error: null };
    },
  }),
}));

import { definirIdentidadeDaConversao } from "@/app/actions/settings/definirIdentidadeDaConversao";

beforeEach(() => {
  fake.atual = {};
  fake.outras = [];
  fake.posse = { ok: true };
  fake.posseChamada = 0;
  fake.gravado = null;
});

describe("identidade da conversão: página nova exige posse", () => {
  it("com a posse provada, grava", async () => {
    expect(await definirIdentidadeDaConversao({ page_id: "12345", whatsapp_business_account_id: "" })).toEqual({ ok: true });
    expect(fake.posseChamada).toBe(1);
    expect(fake.gravado).not.toBeNull();
  });

  it("sem acesso à página: recusa e não grava", async () => {
    fake.posse = { ok: false, motivo: "sem_acesso_a_pagina" };
    expect(await definirIdentidadeDaConversao({ page_id: "12345", whatsapp_business_account_id: "" })).toEqual({
      ok: false,
      error: "sem_acesso_a_pagina",
    });
    expect(fake.gravado).toBeNull();
  });

  it("página declarada por outra empresa: recusa sem perguntar à Meta", async () => {
    fake.outras = [{ id: "org-2" }];
    expect(await definirIdentidadeDaConversao({ page_id: "12345", whatsapp_business_account_id: "" })).toEqual({
      ok: false,
      error: "pagina_em_outra_empresa",
    });
    expect(fake.posseChamada).toBe(0);
    expect(fake.gravado).toBeNull();
  });

  it("apagar e manter a mesma página não pedem prova", async () => {
    expect(await definirIdentidadeDaConversao({ page_id: "", whatsapp_business_account_id: "" })).toEqual({ ok: true });
    fake.atual = { meta_page_id: "12345" };
    expect(await definirIdentidadeDaConversao({ page_id: "12345", whatsapp_business_account_id: "" })).toEqual({ ok: true });
    expect(fake.posseChamada).toBe(0);
  });
});
