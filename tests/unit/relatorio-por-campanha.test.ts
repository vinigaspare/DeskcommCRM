/**
 * Relatório por campanha (Nautilus 5.9).
 *
 * Modos de falha vigiados: o negócio contado na campanha errada (primeiro x
 * último toque trocados); a venda de fora do período entrando; o agendamento
 * do contato sem negócio sumindo; custo dividido por zero ou somado a nível em
 * que a plataforma não informa gasto; retorno calculado com moedas diferentes;
 * planilha quebrando com `;` no nome da campanha.
 */
import { describe, expect, it } from "vitest";

import {
  montarRelatorio,
  relatorioEmCsv,
  type NegocioDoRelatorio,
  type ToqueDoRelatorio,
} from "@/lib/conversoes/relatorio-por-campanha";

const DE = "2026-10-01T00:00:00.000Z";
const ATE = "2026-10-31T23:59:59.000Z";

const toque = (id: string, contactId: string, ocorridoEm: string, extra: Partial<ToqueDoRelatorio> = {}): ToqueDoRelatorio => ({
  id,
  contactId,
  ocorridoEm,
  canal: "anuncio_whatsapp",
  plataforma: "meta_ads",
  campanhaId: null,
  campanhaNome: null,
  conjuntoId: null,
  conjuntoNome: null,
  anuncioId: null,
  anuncioNome: null,
  utmSource: null,
  utmCampaign: null,
  utmContent: null,
  ...extra,
});

const negocio = (extra: Partial<NegocioDoRelatorio>): NegocioDoRelatorio => ({
  id: "n1",
  contactId: "c1",
  criadoEm: "2026-10-10T10:00:00.000Z",
  status: "open",
  fechadoEm: null,
  valorCentavos: null,
  moeda: "BRL",
  toqueDeOrigemId: null,
  ...extra,
});

// O contato c1 chegou pela campanha A (Meta) e voltou pela B (Google).
const toques = [
  toque("t1", "c1", "2026-09-20T10:00:00.000Z", { campanhaId: "A", campanhaNome: "Campanha A" }),
  toque("t2", "c1", "2026-10-09T10:00:00.000Z", {
    plataforma: "google_ads",
    campanhaId: "B",
    campanhaNome: "Campanha B",
    conjuntoId: "B1",
    conjuntoNome: "Conjunto B1",
  }),
];

const base = {
  de: DE,
  ate: ATE,
  agendamentos: [],
  toques,
  custos: [],
} as const;

describe("primeiro e último toque", () => {
  const negocios = [
    negocio({ status: "won", fechadoEm: "2026-10-20T10:00:00.000Z", valorCentavos: 900_00, toqueDeOrigemId: "t2" }),
  ];

  it("no último toque, o negócio vale pela origem que guardou", () => {
    const r = montarRelatorio({ ...base, nivel: "campanha", modelo: "ultimo", negocios });
    expect(r.linhas).toEqual([
      expect.objectContaining({ chave: "google_ads|B", nome: "Campanha B", leads: 1, vendas: 1, valorCentavos: 900_00 }),
    ]);
  });

  it("no primeiro toque, vale o primeiro toque do contato", () => {
    const r = montarRelatorio({ ...base, nivel: "campanha", modelo: "primeiro", negocios });
    expect(r.linhas).toEqual([expect.objectContaining({ chave: "meta_ads|A", leads: 1, vendas: 1 })]);
  });

  it("por conjunto, a linha diz a campanha a que pertence", () => {
    const r = montarRelatorio({ ...base, nivel: "conjunto", modelo: "ultimo", negocios });
    expect(r.linhas[0]).toMatchObject({ nome: "Conjunto B1", campanha: "Campanha B" });
  });
});

describe("o período", () => {
  it("negócio criado fora conta só a venda de dentro, e vice-versa", () => {
    const r = montarRelatorio({
      ...base,
      nivel: "origem",
      modelo: "ultimo",
      negocios: [
        negocio({ id: "velho", criadoEm: "2026-09-01T00:00:00.000Z", status: "won", fechadoEm: "2026-10-05T00:00:00.000Z", toqueDeOrigemId: "t1" }),
        negocio({ id: "novo", criadoEm: "2026-10-12T00:00:00.000Z", status: "won", fechadoEm: "2026-11-05T00:00:00.000Z", toqueDeOrigemId: "t1" }),
      ],
    });
    expect(r.totais).toMatchObject({ leads: 1, vendas: 1 });
  });

  it("o agendamento conta pelo toque mais novo até a hora em que foi marcado", () => {
    const r = montarRelatorio({
      ...base,
      nivel: "campanha",
      modelo: "ultimo",
      negocios: [],
      agendamentos: [
        { contactId: "c1", criadoEm: "2026-10-05T00:00:00.000Z" },
        { contactId: "c1", criadoEm: "2026-10-15T00:00:00.000Z" },
        { contactId: "sem-toque", criadoEm: "2026-10-15T00:00:00.000Z" },
      ],
    });
    const por = Object.fromEntries(r.linhas.map((l) => [l.chave, l.agendamentos]));
    expect(por).toEqual({ "meta_ads|A": 1, "google_ads|B": 1, sem_origem: 1 });
  });
});

describe("o custo", () => {
  const custos = [
    { plataforma: "meta_ads" as const, campanhaId: "A", campanhaNome: "Campanha A", custoCentavos: 300_00, moeda: "BRL" },
    { plataforma: "google_ads" as const, campanhaId: "Z", campanhaNome: "Sem lead", custoCentavos: 50_00, moeda: "BRL" },
  ];
  const negocios = [
    negocio({ id: "n1", status: "won", fechadoEm: "2026-10-20T00:00:00.000Z", valorCentavos: 900_00, toqueDeOrigemId: "t1" }),
    negocio({ id: "n2", contactId: "c1", toqueDeOrigemId: "t1" }),
  ];

  it("custo por lead, por venda e retorno; campanha só com gasto também aparece", () => {
    const r = montarRelatorio({ ...base, nivel: "campanha", modelo: "ultimo", negocios, custos });
    const a = r.linhas.find((l) => l.chave === "meta_ads|A")!;
    expect(a).toMatchObject({
      leads: 2,
      vendas: 1,
      custoCentavos: 300_00,
      custoPorLeadCentavos: 150_00,
      custoPorVendaCentavos: 300_00,
      retorno: 3,
    });
    const z = r.linhas.find((l) => l.chave === "google_ads|Z")!;
    expect(z).toMatchObject({ leads: 0, custoCentavos: 50_00, custoPorLeadCentavos: null, retorno: 0 });
    expect(r.totais).toMatchObject({ custoCentavos: 350_00 });
  });

  it("no nível de anúncio não há custo inventado", () => {
    const r = montarRelatorio({ ...base, nivel: "anuncio", modelo: "ultimo", negocios, custos });
    expect(r.linhas.every((l) => l.custoCentavos === null)).toBe(true);
  });

  it("moedas misturadas: sem retorno", () => {
    const r = montarRelatorio({
      ...base,
      nivel: "campanha",
      modelo: "ultimo",
      custos,
      negocios: [
        ...negocios,
        negocio({ id: "n3", status: "won", fechadoEm: "2026-10-21T00:00:00.000Z", valorCentavos: 100_00, moeda: "USD", toqueDeOrigemId: "t1" }),
      ],
    });
    expect(r.moedasMisturadas).toBe(true);
    expect(r.linhas.every((l) => l.retorno === null)).toBe(true);
  });

  // 6.9: o lead do Google que chegou só com o `utm_campaign` fica na chave do
  // nome; o custo vem pelo id. Os dois têm de cair na mesma linha.
  it("casa o custo pelo nome quando o toque só tem o utm_campaign", () => {
    const r = montarRelatorio({
      ...base,
      nivel: "campanha",
      modelo: "ultimo",
      toques: [toque("tg", "c1", "2026-10-02T00:00:00.000Z", { plataforma: "google_ads", utmCampaign: "Busca Implante" })],
      negocios: [negocio({ toqueDeOrigemId: "tg" })],
      custos: [
        { plataforma: "google_ads", campanhaId: "987", campanhaNome: "busca implante ", custoCentavos: 80_00, moeda: "BRL" },
        { plataforma: "meta_ads", campanhaId: "555", campanhaNome: "Busca Implante", custoCentavos: 10_00, moeda: "BRL" },
      ],
    });
    const google = r.linhas.filter((l) => l.plataforma === "google_ads");
    expect(google).toEqual([
      expect.objectContaining({ leads: 1, custoCentavos: 80_00, custoPorLeadCentavos: 80_00 }),
    ]);
    // O mesmo nome em outra plataforma não rouba o custo.
    expect(r.linhas.find((l) => l.chave === "meta_ads|555")).toMatchObject({ leads: 0, custoCentavos: 10_00 });
  });
});

describe("a planilha", () => {
  it("usa ponto e vírgula, vírgula decimal e protege o nome com aspas", () => {
    const r = montarRelatorio({
      ...base,
      nivel: "campanha",
      modelo: "ultimo",
      toques: [toque("t9", "c1", "2026-10-02T00:00:00.000Z", { campanhaId: "X", campanhaNome: 'Natal; "promo"' })],
      negocios: [negocio({ status: "won", fechadoEm: "2026-10-20T00:00:00.000Z", valorCentavos: 1234_56, toqueDeOrigemId: "t9" })],
    });
    const csv = relatorioEmCsv(r, ["Plataforma", "Campanha", "Nome", "Leads", "Agendamentos", "Vendas", "Valor", "Custo", "CPL", "CPV", "Retorno"]);
    expect(csv.split("\n")[1]).toBe('meta_ads;;"Natal; ""promo""";1;0;1;1234,56;;;;');
  });

  it("mostra como texto a campanha que o contato escreveu como fórmula, e deixa os números intactos", () => {
    const r = montarRelatorio({
      ...base,
      nivel: "campanha",
      modelo: "ultimo",
      toques: [toque("t8", "c1", "2026-10-02T00:00:00.000Z", { campanhaId: "=SOMA(1;2)", campanhaNome: null })],
      negocios: [negocio({ status: "won", fechadoEm: "2026-10-20T00:00:00.000Z", valorCentavos: 10_00, toqueDeOrigemId: "t8" })],
    });
    const csv = relatorioEmCsv(r, ["Plataforma", "Campanha", "Nome", "Leads", "Agendamentos", "Vendas", "Valor", "Custo", "CPL", "CPV", "Retorno"]);
    const linha = csv.split("\n")[1]!;
    // Nenhum trecho que vire célula começa com "=": nem o começo, nem o que vem depois do ";".
    expect(linha).not.toMatch(/(^|[;"])=/);
    expect(linha).toContain(`"'=SOMA(1;2)"`);
    expect(linha.endsWith(";1;0;1;10,00;;;;")).toBe(true);
  });
});
