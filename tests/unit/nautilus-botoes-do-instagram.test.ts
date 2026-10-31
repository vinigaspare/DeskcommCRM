/**
 * Nautilus (9916): botões, clique e link rastreado do Instagram. Prova o
 * payload do botão "continuar fluxo", o recorte do gatilho de clique, a config
 * da DM com botões (limites da Meta) e o token do link rastreado (assinado,
 * só https, recusa adulterado).
 */
import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  env: { INTERNAL_SECRET: "segredo-interno-de-teste-com-tamanho", NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com" },
}));

import {
  configDaDmDoInstagramSchema,
  eventoCasaComGatilhoDoInstagram,
  lerPayloadDoBotao,
  payloadDoBotao,
} from "@/lib/automation/gatilhos-do-instagram";
import { lerTokenDoLink, tokenDoLink, urlDoLinkRastreado } from "@/lib/automation/link-rastreado";

const REGRA = "608648a6-d5cf-48f3-9d5b-729c8098a75e";

describe("botão continuar fluxo", () => {
  it("o payload volta para a mesma regra e botão", () => {
    expect(lerPayloadDoBotao(payloadDoBotao(REGRA, "b1x9"))).toEqual({ regraId: REGRA, botaoId: "b1x9" });
  });

  it("payload de outro sistema (os botões do Motor de DM) é ignorado", () => {
    expect(lerPayloadDoBotao("x:123:no1:b2")).toBeNull();
    expect(lerPayloadDoBotao("nautilus:b:nao-e-uuid:b1")).toBeNull();
  });

  it("o gatilho de clique casa só a regra e o botão escolhidos", () => {
    const config = { regra_id: REGRA, botao_id: "b1x9" };
    expect(eventoCasaComGatilhoDoInstagram("instagram.button_clicked", config, { regra_id: REGRA, botao_id: "b1x9" })).toBe(true);
    expect(eventoCasaComGatilhoDoInstagram("instagram.button_clicked", config, { regra_id: REGRA, botao_id: "zz" })).toBe(false);
    expect(eventoCasaComGatilhoDoInstagram("instagram.button_clicked", {}, { regra_id: REGRA, botao_id: "b1x9" })).toBe(false);
  });
});

describe("DM com botões", () => {
  const botao = { id: "a1", titulo: "Quero o guia", tipo: "fluxo" as const };

  it("aceita até 3 botões e exige URL https no botão de link", () => {
    expect(configDaDmDoInstagramSchema.safeParse({ mensagem: "oi", botoes: [botao] }).success).toBe(true);
    expect(configDaDmDoInstagramSchema.safeParse({ mensagem: "oi", botoes: [{ id: "l1", titulo: "Abrir", tipo: "link" }] }).success).toBe(false);
    expect(
      configDaDmDoInstagramSchema.safeParse({ mensagem: "oi", botoes: [{ id: "l1", titulo: "Abrir", tipo: "link", url: "http://x.com" }] }).success,
    ).toBe(false);
    const quatro = ["a", "b", "c", "d"].map((id) => ({ ...botao, id }));
    expect(configDaDmDoInstagramSchema.safeParse({ mensagem: "oi", botoes: quatro }).success).toBe(false);
  });

  it("limites da Meta: título até 20 e texto até 640 com botão", () => {
    expect(configDaDmDoInstagramSchema.safeParse({ mensagem: "oi", botoes: [{ ...botao, titulo: "x".repeat(21) }] }).success).toBe(false);
    expect(configDaDmDoInstagramSchema.safeParse({ mensagem: "x".repeat(700), botoes: [botao] }).success).toBe(false);
    expect(configDaDmDoInstagramSchema.safeParse({ mensagem: "x".repeat(700) }).success).toBe(true);
  });

  it("recusa dois botões com o mesmo id", () => {
    expect(configDaDmDoInstagramSchema.safeParse({ mensagem: "oi", botoes: [botao, botao] }).success).toBe(false);
  });
});

describe("link rastreado", () => {
  const carga = { o: "org", r: REGRA, b: "l1", c: "contato", u: "https://conteudo.maestroestrategia.com/guia" };

  it("o token volta a mesma carga e a URL aponta para /api/v1/ir/", () => {
    expect(lerTokenDoLink(tokenDoLink(carga))).toEqual(carga);
    expect(urlDoLinkRastreado(carga)).toMatch(/^https:\/\/crm\.exemplo\.com\/api\/v1\/ir\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it("recusa token adulterado e destino que não é https", () => {
    const [corpo, assinatura] = tokenDoLink(carga).split(".");
    const outro = Buffer.from(JSON.stringify({ ...carga, u: "https://golpe.com" })).toString("base64url");
    expect(lerTokenDoLink(`${outro}.${assinatura}`)).toBeNull();
    expect(lerTokenDoLink(`${corpo}.x${assinatura}`)).toBeNull();
    expect(lerTokenDoLink(tokenDoLink({ ...carga, u: "javascript:alert(1)" }))).toBeNull();
  });

  it("a migration cria os cliques e reserva o gatilho de clique", () => {
    const sql = readFileSync("supabase/migrations/20261031030000_9916_botoes_e_links_do_instagram.sql", "utf8");
    expect(sql).toContain("create table if not exists public.cliques_em_links");
    expect(sql).toContain("'instagram.comment_received','instagram.dm_received','instagram.button_clicked'\n  ) then");
    expect(sql).toContain("'instagram.dm_received','instagram.button_clicked') and p_entity_kind='contact'");
  });
});

describe("código do clique que volta no cadastro (Fase 6)", async () => {
  const { codigoDoClique, destinoComCodigo, lerCodigoDoClique } = await import("@/lib/automation/link-rastreado");
  const id = "3f2a9c1e-7b44-4d2a-9f10-0a1b2c3d4e5f";

  it("o código volta o mesmo clique e não casa o formato do Motor de DM", () => {
    const codigo = codigoDoClique(id);
    expect(codigo).toMatch(/^n\.[0-9a-f]{32}\.[A-Za-z0-9_-]{12}$/);
    expect(lerCodigoDoClique(codigo)).toBe(id);
    expect(/^[0-9]{1,18}\.[0-9]{1,18}$/.test(codigo)).toBe(false);
  });

  it("recusa código adulterado, de outro formato ou ausente", () => {
    const codigo = codigoDoClique(id);
    expect(lerCodigoDoClique(codigo.replace(/.$/, (c) => (c === "A" ? "B" : "A")))).toBeNull();
    expect(lerCodigoDoClique("123.456")).toBeNull();
    expect(lerCodigoDoClique(undefined)).toBeNull();
  });

  it("o destino ganha o mdm, trocando um que já exista", () => {
    expect(destinoComCodigo("https://conteudo.maestroestrategia.com/funcoes", "n.x")).toBe("https://conteudo.maestroestrategia.com/funcoes?mdm=n.x");
    expect(destinoComCodigo("https://site.com/p?utm_source=ig&mdm=1.2", "n.y")).toBe("https://site.com/p?utm_source=ig&mdm=n.y");
  });
});
