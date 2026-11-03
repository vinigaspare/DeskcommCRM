/**
 * TikTok (Nautilus 5.7).
 *
 * Modos de falha vigiados: o clique do TikTok no formulário virando lead sem
 * origem; o telefone e o e-mail saindo em claro; o token na URL; o evento de
 * teste contando como real; a recusa do TikTok virando "enviado"; e o envio
 * sem identidade nenhuma indo à rede.
 *
 * O formato segue a documentação pública da Events API 2.0. NÃO há prova com
 * um pixel de verdade (depende do acesso do dono do produto).
 */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { lerAtribuicao } from "@/lib/conversoes/leitura-da-atribuicao";
import { montarCorpo, transporteTiktok } from "@/lib/plataformas-de-anuncio/tiktok/conversions";
import { transporteDe } from "@/lib/plataformas-de-anuncio/registry";
import type { ConversaoOffline, CredencialDeConversao } from "@/lib/plataformas-de-anuncio/types";
import { extrairAtribuicaoDoInbound } from "@/lib/webhooks/inbound";

const h = (v: string) => createHash("sha256").update(v).digest("hex");

const credencial: CredencialDeConversao = {
  datasetId: "C1ABCDEF2GHIJ3KLMN4O",
  accessToken: "token-do-tiktok-com-mais-de-vinte",
  testEventCode: "TEST123",
};

const conversao = (extra: Partial<ConversaoOffline> = {}): ConversaoOffline => ({
  organizationId: "org",
  leadId: "lead",
  evento: "Regra:11111111-1111-4111-8111-111111111111",
  eventoId: "lead:Regra:11111111-1111-4111-8111-111111111111",
  ocorridoEm: new Date(),
  cliqueDeOrigem: "ttclid-1",
  ttp: "ttp-cookie",
  telefone: "5511988887777",
  valorCentavos: null,
  moeda: "BRL",
  eventoNaPlataforma: "SubmitForm",
  cliente: {
    idExterno: "contato",
    email: "Maria@Exemplo.com",
    nome: null,
    cidade: null,
    estado: null,
    cep: null,
    ip: null,
    navegador: null,
  },
  ...extra,
});

afterEach(() => vi.restoreAllMocks());

describe("o corpo do envio", () => {
  it("leva o clique, o cookie, o telefone e o e-mail em hash, e o código de teste", () => {
    const { corpo } = montarCorpo(credencial, conversao());
    expect(corpo).toMatchObject({
      event_source: "web",
      event_source_id: "C1ABCDEF2GHIJ3KLMN4O",
      test_event_code: "TEST123",
      data: [
        {
          event: "SubmitForm",
          event_id: "lead:Regra:11111111-1111-4111-8111-111111111111",
          user: {
            ttclid: "ttclid-1",
            ttp: "ttp-cookie",
            phone: h("+5511988887777"),
            email: h("maria@exemplo.com"),
            external_id: h("contato"),
          },
        },
      ],
    });
    expect(JSON.stringify(corpo)).not.toContain("5511988887777");
    expect(JSON.stringify(corpo)).not.toContain("Maria@");
  });

  it("valor só quando a regra mandou", () => {
    expect(montarCorpo(credencial, conversao()).corpo.data[0]).not.toHaveProperty("properties");
    expect(
      montarCorpo(credencial, conversao({ valorCentavos: 300_00 })).corpo.data[0],
    ).toMatchObject({ properties: { value: 300, currency: "BRL" } });
  });
});

describe("o envio", () => {
  it("token no cabeçalho, nunca na URL; code 0 é enviado, com as chaves que foram", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response('{"code":0,"message":"OK"}', { status: 200 }));
    const r = await transporteTiktok.enviar(credencial, conversao());
    expect(r).toMatchObject({ tipo: "ok" });
    const [url, init] = spy.mock.calls[0]!;
    expect(String(url)).not.toContain("token");
    expect((init as RequestInit).headers).toMatchObject({ "Access-Token": credencial.accessToken });
  });

  it("recusa do TikTok (code diferente de 0) não vira enviado", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response('{"code":40002,"message":"Invalid pixel code"}', { status: 200 }),
    );
    const r = await transporteTiktok.enviar(credencial, conversao());
    expect(r).toMatchObject({ tipo: "permanente", detalhe: "Invalid pixel code" });
  });

  it("5xx e 429 são passageiros", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 503 }));
    expect((await transporteTiktok.enviar(credencial, conversao())).tipo).toBe("transitorio");
  });

  it("sem clique e sem telefone ou e-mail: recusa sem ir à rede", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const r = await transporteTiktok.enviar(
      credencial,
      conversao({ cliqueDeOrigem: "", ttp: null, telefone: null, cliente: undefined }),
    );
    expect(r.tipo).toBe("permanente");
    expect(spy).not.toHaveBeenCalled();
  });

  it("o registro de plataformas já entrega o transporte do TikTok", () => {
    expect(transporteDe("tiktok_ads")).toBe(transporteTiktok);
  });
});

describe("o clique do TikTok no formulário", () => {
  it("o ttclid vira origem do TikTok, com o ttp guardado", () => {
    expect(extrairAtribuicaoDoInbound({ ttclid: "tt-1", ttp: "cookie-1" })).toMatchObject({
      plataforma: "tiktok_ads",
      sourceId: "tt-1",
      bruto: { ttclid: "tt-1", ttp: "cookie-1" },
    });
  });

  it("o envio lê o ttp que o formulário gravou", async () => {
    const admin = {
      from: () => {
        const q = {
          select: () => q,
          eq: () => q,
          not: () => q,
          order: () => q,
          limit: () => q,
          maybeSingle: async () => ({
            data: {
              phone_number: "5511988887777",
              source_metadata: {
                ad_platform: "tiktok_ads",
                ad_source_id: "tt-1",
                ad_raw: { ttclid: "tt-1", ttp: "cookie-1" },
              },
            },
            error: null,
          }),
        };
        return q;
      },
    };
    expect(await lerAtribuicao(admin as never, "org", "contato")).toMatchObject({
      temAtribuicao: true,
      atribuicao: { plataforma: "tiktok_ads", cliqueDeOrigem: "tt-1", ttp: "cookie-1" },
    });
  });
});
