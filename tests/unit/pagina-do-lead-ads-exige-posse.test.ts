// @vitest-environment node
/**
 * Ligar uma página do Facebook ao Lead Ads exige que a empresa prove, com a
 * PRÓPRIA conexão da Meta, que administra a página.
 *
 * A página escolhe a empresa de cada formulário que a Meta avisa. Sem prova, o
 * primeiro que declarasse a página ficava com os leads dela. Aqui:
 * a pergunta à Graph (`me/accounts`), com a Graph dublada: nada chama a Meta.
 * A rota do PATCH está em `pagina-do-lead-ads-rota-exige-posse.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  leitura: null as string | null,
  conversao: null as string | null,
}));

vi.mock("@/lib/plataformas-de-anuncio/credenciais-de-leitura", () => ({
  lerCredencialDeLeitura: async () =>
    fake.leitura ? { ok: true, credencial: { accessToken: fake.leitura } } : { ok: false, motivo: "sem_conexao" },
}));
vi.mock("@/lib/plataformas-de-anuncio/credenciais", () => ({
  lerCredencial: async () =>
    fake.conversao ? { ok: true, credencial: { accessToken: fake.conversao } } : { ok: false, motivo: "sem_conexao" },
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { empresaTemAcessoAPagina } from "@/lib/plataformas-de-anuncio/meta/posse-da-pagina";

function graph(paginasPorToken: Record<string, Array<Array<string>>>) {
  const chamadas: Array<{ url: string; auth: string | null }> = [];
  const buscar = async (url: string, init: RequestInit) => {
    const auth = new Headers(init.headers).get("authorization");
    chamadas.push({ url, auth });
    const token = (auth ?? "").replace(/^Bearer /, "");
    const paginas = paginasPorToken[token];
    if (!paginas) return new Response(JSON.stringify({ error: { code: 190 } }), { status: 400 });
    const indice = Number(new URL(url).searchParams.get("after") ?? "0");
    const pagina = paginas[indice] ?? [];
    const proxima = indice + 1 < paginas.length ? `https://graph.facebook.com/v22.0/me/accounts?after=${indice + 1}` : undefined;
    return new Response(JSON.stringify({ data: pagina.map((id) => ({ id })), paging: proxima ? { next: proxima } : {} }), { status: 200 });
  };
  return { buscar, chamadas };
}

beforeEach(() => {
  fake.leitura = null;
  fake.conversao = null;
});

describe("empresaTemAcessoAPagina (Graph dublada)", () => {
  it("sem conexão da Meta na empresa: recusa sem chamar a Graph", async () => {
    const g = graph({});
    expect(await empresaTemAcessoAPagina({} as never, "org", "12345", g.buscar)).toEqual({ ok: false, motivo: "sem_conexao_da_meta" });
    expect(g.chamadas).toHaveLength(0);
  });

  it("a conta conectada administra a página (na segunda página da lista): liga; o token vai no cabeçalho", async () => {
    fake.leitura = "token-leitura";
    const g = graph({ "token-leitura": [["11111"], ["12345"]] });
    expect(await empresaTemAcessoAPagina({} as never, "org", "12345", g.buscar)).toEqual({ ok: true });
    expect(g.chamadas.every((c) => c.auth === "Bearer token-leitura" && !c.url.includes("token-leitura"))).toBe(true);
  });

  it("a conta conectada não administra a página: recusa", async () => {
    fake.leitura = "token-leitura";
    fake.conversao = "token-conversao";
    const g = graph({ "token-leitura": [["11111"]], "token-conversao": [["22222"]] });
    expect(await empresaTemAcessoAPagina({} as never, "org", "12345", g.buscar)).toEqual({ ok: false, motivo: "sem_acesso_a_pagina" });
  });

  it("a paginação não segue endereço fora do host da Graph", async () => {
    fake.leitura = "token-leitura";
    const chamadas: string[] = [];
    const buscar = async (url: string) => {
      chamadas.push(url);
      return new Response(JSON.stringify({ data: [], paging: { next: "https://outro.example.test/me/accounts" } }), { status: 200 });
    };
    expect(await empresaTemAcessoAPagina({} as never, "org", "12345", buscar)).toEqual({ ok: false, motivo: "sem_acesso_a_pagina" });
    expect(chamadas).toHaveLength(1);
  });
});
