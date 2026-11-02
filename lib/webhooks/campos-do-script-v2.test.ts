import { describe, expect, it } from "vitest";

import {
  aplicarConsentimentoDoRastreio,
  consentimentoDoEnvio,
  recusouRastreio,
} from "@/lib/leads/consentimento-de-rastreio";

import { chaveDeRastreio, extrairAtribuicaoDoInbound, mapInboundPayload } from "./inbound";

/** O envio de um formulário preenchido pelo script v2 (Bloco 5.1). */
const ENVIO = {
  nome: "Maria Teste",
  telefone: "11 98888-7777",
  utm_source: "google",
  utm_id: "123",
  gbraid: "0AAAA-ios",
  ttclid: "E.C.P.tiktok",
  _ttp: "ttp-cookie",
  msclkid: "ms-1",
  li_fat_id: "li-1",
  cf_utm_campaign: "natal",
  event_id: "6d9f0a52-7c1b-4c55-9d7c-0a1b2c3d4e5f",
  pagina_de_entrada: "https://www.loja.com.br/oferta",
  site_de_origem: "google.com",
  nautilus_toques: '{"v":2}',
  mensagem: "quero saber o preço",
};

describe("campos do script v2 no webhook", () => {
  it("nome canônico: cf_ do RD, cookie do pixel com sublinhado, resposta comum fica de fora", () => {
    expect(chaveDeRastreio("cf_gclid")).toBe("gclid");
    expect(chaveDeRastreio("CF_UTM_SOURCE")).toBe("utm_source");
    expect(chaveDeRastreio("_fbc")).toBe("fbc");
    expect(chaveDeRastreio("_ttp")).toBe("ttp");
    expect(chaveDeRastreio("event_id")).toBe("event_id");
    expect(chaveDeRastreio("cf_cidade")).toBeNull();
    expect(chaveDeRastreio("origem")).toBeNull();
  });

  it("todos os campos do script vão para source_metadata, nenhum vira campo do card", () => {
    const lead = mapInboundPayload(ENVIO);
    expect(lead.custom_fields).toEqual({ mensagem: "quero saber o preço" });
    expect(lead.source_metadata).toEqual({
      utm_source: "google",
      utm_id: "123",
      gbraid: "0AAAA-ios",
      ttclid: "E.C.P.tiktok",
      ttp: "ttp-cookie",
      msclkid: "ms-1",
      li_fat_id: "li-1",
      utm_campaign: "natal",
      event_id: "6d9f0a52-7c1b-4c55-9d7c-0a1b2c3d4e5f",
      pagina_de_entrada: "https://www.loja.com.br/oferta",
      site_de_origem: "google.com",
      nautilus_toques: '{"v":2}',
    });
  });

  it("gbraid sozinho já é atribuição do Google, guardado como gbraid e não como gclid", () => {
    const atribuicao = extrairAtribuicaoDoInbound(mapInboundPayload(ENVIO).source_metadata);
    expect(atribuicao).toMatchObject({
      plataforma: "google_ads",
      sourceId: "0AAAA-ios",
      bruto: { click_identifiers: { gbraid: "0AAAA-ios" } },
    });
  });

  it("recusa no site: identificadores somem e a atribuição não nasce", () => {
    const metadata = aplicarConsentimentoDoRastreio(
      mapInboundPayload({ ...ENVIO, gclid: "g1", fbp: "fb.1.1.2", consentimento_marketing: "nao" })
        .source_metadata,
      new Date("2026-11-01T12:00:00Z"),
    );
    expect(metadata).not.toHaveProperty("gclid");
    expect(metadata).not.toHaveProperty("gbraid");
    expect(metadata).not.toHaveProperty("fbp");
    expect(metadata).not.toHaveProperty("nautilus_toques");
    expect(metadata).not.toHaveProperty("consentimento_marketing");
    expect(metadata).toMatchObject({
      utm_source: "google",
      event_id: "6d9f0a52-7c1b-4c55-9d7c-0a1b2c3d4e5f",
      rastreio_consentimento: "recusado",
      rastreio_consentimento_em: "2026-11-01T12:00:00.000Z",
    });
    expect(consentimentoDoEnvio(metadata)).toBe("recusado");
    expect(extrairAtribuicaoDoInbound({ ...metadata, gclid: "voltou" })).toBeNull();
    expect(recusouRastreio(metadata)).toBe(true);
  });

  it("aceite fica registrado e não tira nada; sem sinal, nada muda", () => {
    const aceito = aplicarConsentimentoDoRastreio({ gclid: "g1", consentimento_marketing: "sim" });
    expect(aceito).toMatchObject({ gclid: "g1", rastreio_consentimento: "aceito" });
    expect(recusouRastreio(aceito)).toBe(false);
    const semSinal = { gclid: "g1" };
    expect(aplicarConsentimentoDoRastreio(semSinal)).toBe(semSinal);
    expect(consentimentoDoEnvio(semSinal)).toBeNull();
  });
});
