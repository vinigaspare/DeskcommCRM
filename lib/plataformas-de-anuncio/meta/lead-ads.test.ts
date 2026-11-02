import { describe, expect, it } from "vitest";

import { extrairAtribuicaoDoInbound, mapInboundPayload } from "@/lib/webhooks/inbound";
import { toqueDoFormulario } from "@/lib/leads/toques";

import { avisosDeLead, corpoDaCaptacao, type LeadDaMeta } from "./lead-ads";

/** O aviso como a Meta manda (objeto page, campo leadgen). */
const AVISO = {
  object: "page",
  entry: [
    {
      id: "111222333444",
      time: 1793577600,
      changes: [
        {
          field: "leadgen",
          value: {
            leadgen_id: "900000000000001",
            page_id: "111222333444",
            form_id: "700000000000001",
            ad_id: "120000000000001",
            adgroup_id: "120000000000002",
            created_time: 1793577600,
          },
        },
        { field: "feed", value: { item: "post" } },
      ],
    },
  ],
};

const LEAD: LeadDaMeta = {
  id: "900000000000001",
  created_time: "2026-11-01T22:00:00+0000",
  form_id: "700000000000001",
  ad_id: "120000000000001",
  ad_name: "Vídeo depoimento",
  adset_id: "120000000000002",
  adset_name: "Mulheres 30-45 SP",
  campaign_id: "120000000000003",
  campaign_name: "Black Friday Leads",
  platform: "ig",
  field_data: [
    { name: "full_name", values: ["Maria Teste"] },
    { name: "phone_number", values: ["+5511900000521"] },
    { name: "email", values: ["maria@exemplo.test"] },
    { name: "qual_o_melhor_horario?", values: ["manhã"] },
    { name: "interesses", values: ["corte", "coloração"] },
  ],
};

describe("Meta Lead Ads (Bloco 5.3)", () => {
  it("lê só os avisos leadgen do objeto page", () => {
    expect(avisosDeLead(AVISO)).toEqual([
      {
        leadgenId: "900000000000001",
        pageId: "111222333444",
        formId: "700000000000001",
        adId: "120000000000001",
      },
    ]);
    expect(avisosDeLead({ object: "whatsapp_business_account", entry: AVISO.entry })).toEqual([]);
    expect(avisosDeLead({ object: "page", entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: "abc" } }] }] })).toEqual([]);
    expect(avisosDeLead(null)).toEqual([]);
  });

  it("monta o corpo da captação: contato, respostas e a origem do anúncio", () => {
    expect(corpoDaCaptacao(LEAD, "111222333444")).toEqual({
      external_id: "meta_lead:900000000000001",
      nome: "Maria Teste",
      telefone: "+5511900000521",
      email: "maria@exemplo.test",
      "qual_o_melhor_horario?": "manhã",
      interesses: "corte, coloração",
      meta_leadgen_id: "900000000000001",
      meta_page_id: "111222333444",
      meta_form_id: "700000000000001",
      lead_ads_criado_em: "2026-11-01T22:00:00.000Z",
      lead_ads_plataforma: "ig",
      ad_id: "120000000000001",
      ad_name: "Vídeo depoimento",
      adset_id: "120000000000002",
      adset_name: "Mulheres 30-45 SP",
      campaign_id: "120000000000003",
      campaign_name: "Black Friday Leads",
    });
  });

  it("nome em duas partes vira nome completo", () => {
    const corpo = corpoDaCaptacao(
      { id: "1", field_data: [{ name: "first_name", values: ["Ana"] }, { name: "last_name", values: ["Lima"] }] },
      "111222333444",
    );
    expect(corpo.nome).toBe("Ana Lima");
  });

  it("na captação, respostas viram campo do negócio e a origem não", () => {
    const lead = mapInboundPayload(corpoDaCaptacao(LEAD, "111222333444"));
    expect(lead).toMatchObject({ name: "Maria Teste", email: "maria@exemplo.test" });
    expect(lead.custom_fields).toEqual({
      external_id: "meta_lead:900000000000001",
      "qual_o_melhor_horario?": "manhã",
      interesses: "corte, coloração",
    });
    expect(lead.source_metadata).toMatchObject({ campaign_name: "Black Friday Leads", meta_leadgen_id: "900000000000001" });
  });

  it("atribuição na Meta sem clique; toque lead_ads com nomes e a hora do envio", () => {
    const { source_metadata } = mapInboundPayload(corpoDaCaptacao(LEAD, "111222333444"));
    expect(extrairAtribuicaoDoInbound(source_metadata)).toMatchObject({
      plataforma: "meta_ads",
      sourceId: null,
      adId: "120000000000001",
      titulo: "Vídeo depoimento",
    });
    expect(toqueDoFormulario(source_metadata, "fonte-1")).toMatchObject({
      canal: "lead_ads",
      plataforma: "meta_ads",
      ocorridoEm: "2026-11-01T22:00:00.000Z",
      campanha: { id: "120000000000003", nome: "Black Friday Leads" },
      conjunto: { nome: "Mulheres 30-45 SP" },
      anuncio: { nome: "Vídeo depoimento" },
      chave: "lead_ads:900000000000001",
    });
  });
});
