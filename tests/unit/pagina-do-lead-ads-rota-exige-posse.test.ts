// @vitest-environment node
/**
 * PATCH /api/v1/webhook-sources/[id] com `meta_page_id`: a página nova só é
 * ligada pelo servidor depois da prova de posse; a recusa diz o motivo.
 * A prova em si (pergunta à Graph) está em `pagina-do-lead-ads-exige-posse`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  fonte: { id: "fonte-1", meta_page_id: null as string | null, authorize_ai_on_capture: false, secret_encrypted: null },
  emOutra: [] as Array<{ id: string }>,
  posse: { ok: true } as { ok: true } | { ok: false; motivo: string },
  posseChamada: 0,
  sessao: [] as Record<string, unknown>[],
  servidor: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({ ok: true, user: { id: "user-1", idioma: "pt" }, org: { orgId: "org-1", role: "manager" } }),
}));
vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/plataformas-de-anuncio/meta/posse-da-pagina", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  empresaTemAcessoAPagina: async () => {
    fake.posseChamada += 1;
    return fake.posse;
  },
}));
function cadeia(destino: Record<string, unknown>[], lida: () => unknown) {
  const c: Record<string, unknown> = {
    select: () => c,
    eq: () => c,
    neq: () => c,
    limit: async () => ({ data: fake.emOutra, error: null }),
    update: (patch: Record<string, unknown>) => {
      destino.push(patch);
      return c;
    },
    maybeSingle: async () => ({ data: lida(), error: null }),
    single: async () => ({ data: { ...fake.fonte, ...Object.assign({}, ...destino) }, error: null }),
  };
  return c;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: () => cadeia(fake.sessao, () => fake.fonte) }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => cadeia(fake.servidor, () => null) }),
}));

import { PATCH } from "@/app/api/v1/webhook-sources/[id]/route";

beforeEach(() => {
  fake.fonte = { id: "fonte-1", meta_page_id: null, authorize_ai_on_capture: false, secret_encrypted: null };
  fake.emOutra = [];
  fake.posse = { ok: true };
  fake.posseChamada = 0;
  fake.sessao = [];
  fake.servidor = [];
});

async function patch(corpo: Record<string, unknown>) {
  const res = await PATCH(
    new NextRequest("http://localhost/api/v1/webhook-sources/fonte-1", { method: "PATCH", body: JSON.stringify(corpo) }),
    { params: Promise.resolve({ id: "fonte-1" }) },
  );
  return { status: res.status, corpo: (await res.json()) as { error?: { code: string; message: string } } };
}

describe("ligar a página do Lead Ads", () => {
  it("com a posse provada, a página é gravada pelo servidor e não pela sessão", async () => {
    const r = await patch({ meta_page_id: "12345" });
    expect(r.status).toBe(200);
    expect(fake.posseChamada).toBe(1);
    expect(fake.sessao.some((p) => "meta_page_id" in p)).toBe(false);
    expect(fake.servidor).toEqual([{ meta_page_id: "12345" }]);
  });

  it("sem acesso à página pela conexão da empresa: 422 com a frase da recusa, nada gravado", async () => {
    fake.posse = { ok: false, motivo: "sem_acesso_a_pagina" };
    const r = await patch({ meta_page_id: "12345" });
    expect(r.status).toBe(422);
    expect(r.corpo.error?.message).toContain("não administra esta página");
    expect(fake.sessao).toHaveLength(0);
    expect(fake.servidor).toHaveLength(0);
  });

  it("sem conexão da Meta: 422 pedindo para conectar", async () => {
    fake.posse = { ok: false, motivo: "sem_conexao_da_meta" };
    const r = await patch({ meta_page_id: "12345" });
    expect(r.status).toBe(422);
    expect(r.corpo.error?.message).toContain("Conecte a conta da Meta");
  });

  it("página já ligada em outra empresa: 409 dizendo que o administrador da instalação resolve", async () => {
    fake.emOutra = [{ id: "fonte-de-outra" }];
    const r = await patch({ meta_page_id: "12345" });
    expect(r.status).toBe(409);
    expect(r.corpo.error?.message).toContain("outra empresa");
    expect(fake.posseChamada).toBe(0);
    expect(fake.servidor).toHaveLength(0);
  });

  it("desligar (nulo) e manter a mesma página não pedem prova", async () => {
    expect((await patch({ meta_page_id: null })).status).toBe(200);
    fake.fonte.meta_page_id = "12345";
    expect((await patch({ meta_page_id: "12345", is_active: true })).status).toBe(200);
    expect(fake.posseChamada).toBe(0);
    expect(fake.servidor).toHaveLength(0);
  });
});
