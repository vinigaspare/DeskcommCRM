/**
 * Google Ads, leitura de campanhas (Nautilus 6.9).
 *
 * Modos de falha vigiados: razão dividida por zero virando 0 em vez de "—";
 * a moeda da conta perdida (e o custo formatado em real numa conta em dólar);
 * o custo em micros sem a divisão; a consulta sem os campos novos; o escopo
 * que falta lido como "sem permissão" em vez de "reconecte".
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./config", () => ({
  configuracaoDoGoogleAds: () => ({
    clientId: "cid",
    clientSecret: "segredo",
    developerToken: "dev",
    redirectUri: "http://localhost/cb",
  }),
}));
vi.mock("./token", () => ({
  renovarToken: vi.fn(async () => ({ ok: true, token: { access_token: "acesso" } })),
}));

import { classificarRecusa, lerCampanhas, type CampanhaGoogle } from "./api-google-ads";
import { montarTabelaDeCampanhasGoogle } from "./tabela-de-campanhas";

const campanha = (extra: Partial<CampanhaGoogle>): CampanhaGoogle => ({
  id: "1",
  nome: "Busca",
  status: "ENABLED",
  tipo: "SEARCH",
  impressoes: 0,
  cliques: 0,
  custo: 0,
  conversoes: 0,
  valorDasConversoes: 0,
  moeda: "BRL",
  ...extra,
});

describe("montarTabelaDeCampanhasGoogle", () => {
  it("calcula CTR, CPC e custo por conversão e ordena por custo", () => {
    const t = montarTabelaDeCampanhasGoogle([
      campanha({ id: "a", nome: "Barata", impressoes: 1000, cliques: 50, custo: 25, conversoes: 5 }),
      campanha({ id: "b", nome: "Cara", impressoes: 2000, cliques: 40, custo: 200, conversoes: 4, valorDasConversoes: 1200 }),
    ]);
    expect(t.linhas.map((l) => l.id)).toEqual(["b", "a"]);
    expect(t.linhas[1]).toMatchObject({ ctr: 5, cpcMedio: 0.5, custoPorConversao: 5 });
    expect(t.totais).toMatchObject({
      impressoes: 3000,
      cliques: 90,
      custo: 225,
      conversoes: 9,
      valorDasConversoes: 1200,
      ctr: 3,
      cpcMedio: 2.5,
      custoPorConversao: 25,
    });
  });

  it("sem impressão, clique ou conversão a razão é null, nunca zero", () => {
    const t = montarTabelaDeCampanhasGoogle([campanha({ custo: 10 })]);
    expect(t.linhas[0]).toMatchObject({ ctr: null, cpcMedio: null, custoPorConversao: null });
  });

  it("a moeda é a que o Google disse, e null quando ele não disse", () => {
    expect(montarTabelaDeCampanhasGoogle([campanha({ moeda: "USD" })]).moeda).toBe("USD");
    expect(montarTabelaDeCampanhasGoogle([campanha({ moeda: null })]).moeda).toBeNull();
    expect(montarTabelaDeCampanhasGoogle([]).linhas).toEqual([]);
  });
});

describe("lerCampanhas", () => {
  afterEach(() => vi.unstubAllGlobals());

  const conexao = { refreshToken: "r", customerId: "1234567890", loginCustomerId: "999" };

  it("pede tipo, moeda e valor e converte micros", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          results: [
            {
              campaign: { id: "77", name: "PMax", status: "ENABLED", advertisingChannelType: "PERFORMANCE_MAX" },
              customer: { currencyCode: "usd" },
              metrics: { impressions: "300", clicks: "12", costMicros: "4560000", conversions: 2.5, conversionsValue: 99.9 },
            },
            { lixo: true },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const r = await lerCampanhas(conexao, { de: "2026-10-01", ate: "2026-10-31" });
    expect(r).toEqual({
      ok: true,
      dados: [
        {
          id: "77",
          nome: "PMax",
          status: "ENABLED",
          tipo: "PERFORMANCE_MAX",
          impressoes: 300,
          cliques: 12,
          custo: 4.56,
          conversoes: 2.5,
          valorDasConversoes: 99.9,
          moeda: "USD",
        },
      ],
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/customers/1234567890/googleAds:search");
    expect((init.headers as Record<string, string>)["login-customer-id"]).toBe("999");
    const consulta = JSON.parse(String(init.body)).query as string;
    expect(consulta).toContain("campaign.advertising_channel_type");
    expect(consulta).toContain("customer.currency_code");
    expect(consulta).toContain("metrics.conversions_value");
    expect(consulta).toContain("BETWEEN '2026-10-01' AND '2026-10-31'");
  });

  it("recusa período fora do formato sem chamar o Google", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const r = await lerCampanhas(conexao, { de: "2026-10-01' OR 1=1", ate: "2026-10-31" });
    expect(r).toMatchObject({ ok: false, falha: "recusado" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("escopo faltando pede reconexão; 5xx é transitório", () => {
    expect(
      classificarRecusa(403, { error: { message: "Request had insufficient authentication scopes." } }).falha,
    ).toBe("reconectar");
    expect(classificarRecusa(503, {}).falha).toBe("transitorio");
  });
});
