import { describe, expect, it, vi } from "vitest";

import {
  linhaDoToque,
  plataformaDe,
  registrarToques,
  toqueDaAtribuicao,
  toqueDoFormulario,
  toquesDoSite,
} from "./toques";

const ORG = "00000000-0000-4000-8000-000000000001";
const CONTATO = "00000000-0000-4000-8000-000000000002";

describe("toques (Bloco 5.2)", () => {
  it("lê os dois toques do script v2, com a hora de cada visita", () => {
    const json = JSON.stringify({
      v: 2,
      primeiro: {
        gclid: "g1",
        utm_source: "google",
        utm_campaign: "natal",
        pagina_de_entrada: "https://loja.com.br/",
        site_de_origem: "google.com",
        em: "2026-10-01T10:00:00.000Z",
      },
      ultimo: { fbclid: "IwAR1", fbc: "fb.1.1793577683964.IwAR1", utm_source: "facebook", em: "2026-11-01T10:00:00.000Z" },
    });
    const [primeiro, ultimo] = toquesDoSite(json);
    expect(primeiro).toMatchObject({
      canal: "site",
      plataforma: "google_ads",
      ocorridoEm: "2026-10-01T10:00:00.000Z",
      utm: { utm_source: "google", utm_campaign: "natal" },
      identificadores: { gclid: "g1" },
      siteDeOrigem: "google.com",
      chave: "site:2026-10-01T10:00:00.000Z",
    });
    expect(ultimo).toMatchObject({ plataforma: "meta_ads", identificadores: { fbclid: "IwAR1" } });
  });

  it("primeiro igual ao último vira um toque só; JSON ruim ou versão errada, nenhum", () => {
    const t = { utm_source: "x", em: "2026-11-01T10:00:00.000Z" };
    expect(toquesDoSite(JSON.stringify({ v: 2, primeiro: t, ultimo: t }))).toHaveLength(1);
    expect(toquesDoSite("{")).toEqual([]);
    expect(toquesDoSite(JSON.stringify({ v: 1, ultimo: t }))).toEqual([]);
    expect(toquesDoSite(JSON.stringify({ v: 2, ultimo: { utm_source: "sem data" } }))).toEqual([]);
    expect(toquesDoSite(null)).toEqual([]);
  });

  it("o envio do formulário é um toque com event_id como chave", () => {
    const toque = toqueDoFormulario(
      {
        utm_source: "tiktok",
        utm_medium: "paid",
        ttclid: "tt-1",
        ttp: "ttp-1",
        event_id: "ev-1",
        pagina_de_entrada: "https://loja.com.br/oferta",
        campaign_id: "123",
      },
      "fonte-1",
    );
    expect(toque).toMatchObject({
      canal: "formulario",
      plataforma: "tiktok_ads",
      identificadores: { ttclid: "tt-1", ttp: "ttp-1" },
      eventId: "ev-1",
      chave: "formulario:ev-1",
      referencia: "fonte-1",
      campanha: { id: "123" },
    });
  });

  it("plataforma pelo clique; sem clique, só UTM de mídia paga conta", () => {
    expect(plataformaDe({ msclkid: "m" })).toBe("microsoft_ads");
    expect(plataformaDe({ li_fat_id: "l" })).toBe("linkedin_ads");
    expect(plataformaDe({}, { utm_source: "instagram", utm_medium: "paid_social" })).toBe("meta_ads");
    expect(plataformaDe({}, { utm_source: "google", utm_medium: "organic" })).toBeNull();
    expect(plataformaDe({}, { utm_source: "newsletter", utm_medium: "cpc" })).toBeNull();
  });

  it("o anúncio de WhatsApp guarda o ctwa_clid como clique e o anúncio", () => {
    const toque = toqueDaAtribuicao(
      {
        plataforma: "meta_ads",
        sourceId: "ctwa-abc",
        adId: "ad-9",
        titulo: "Promoção de novembro",
        corpo: null,
        sourceUrl: null,
        bruto: { source_id: "ad-9" },
      },
      "anuncio_whatsapp",
      { chave: "anuncio_whatsapp:ctwa-abc" },
    );
    const linha = linhaDoToque(ORG, CONTATO, toque);
    expect(linha).toMatchObject({
      canal: "anuncio_whatsapp",
      plataforma: "meta_ads",
      clique: "ctwa-abc",
      anuncio_id: "ad-9",
      anuncio_nome: "Promoção de novembro",
      identificadores: { ctwa_clid: "ctwa-abc" },
      chave: "anuncio_whatsapp:ctwa-abc",
    });
  });

  it("o clique do Google casado leva as UTMs da página de captura (furo 2)", () => {
    const toque = toqueDaAtribuicao(
      {
        plataforma: "google_ads",
        sourceId: "gb-1",
        adId: null,
        titulo: null,
        corpo: null,
        sourceUrl: null,
        bruto: { token: "K7M2P9", click_identifiers: { gbraid: "gb-1" } },
        utm: { utm_source: "google", utm_campaign: "natal" },
      },
      "pagina_de_captura",
    );
    expect(linhaDoToque(ORG, CONTATO, toque)).toMatchObject({
      clique: "gb-1",
      utm_campaign: "natal",
      identificadores: { gbraid: "gb-1" },
    });
  });

  it("macro sem resolver e identificador com caractere estranho ficam de fora", () => {
    const linha = linhaDoToque(
      ORG,
      CONTATO,
      toqueDoFormulario({ utm_campaign: "{campaignid}", gclid: "<script>", utm_source: "google" }, null),
    );
    expect(linha.utm_campaign).toBeNull();
    expect(linha.identificadores).toEqual({});
    expect(linha.utm_source).toBe("google");
    expect(linha).not.toHaveProperty("chave");
  });

  it("gravação idempotente pela chave e falha que não derruba quem chamou", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    await registrarToques({ from: () => ({ upsert }) } as never, ORG, CONTATO, [
      { canal: "manual", chave: "manual" },
    ]);
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ canal: "manual", chave: "manual" }), {
      onConflict: "organization_id,contact_id,chave",
      ignoreDuplicates: true,
    });
    await expect(
      registrarToques({ from: () => { throw new Error("sem banco"); } } as never, ORG, CONTATO, [{ canal: "manual" }]),
    ).resolves.toBeUndefined();
  });
});
