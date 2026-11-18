import { describe, expect, it } from "vitest";

import { blocosDaInterface, esperandoResposta, limitesDoDia, saudacao, type ConversaCrua, janelaDoInicio, lerPeriodoDoInicio, variacao } from "./inicio";

const conversa = (p: Partial<ConversaCrua>): ConversaCrua => ({
  id: "c",
  status: "open",
  is_group: false,
  last_inbound_at: null,
  last_outbound_at: null,
  contacts: null,
  ...p,
});

describe("limitesDoDia", () => {
  it("hoje começa à meia-noite do fuso da empresa", () => {
    const { inicio, fim, diaIso } = limitesDoDia(new Date("2026-10-31T02:30:00Z"), "America/Sao_Paulo");
    expect(diaIso).toBe("2026-10-30");
    expect(inicio.toISOString()).toBe("2026-10-30T03:00:00.000Z");
    expect(fim.toISOString()).toBe("2026-10-31T03:00:00.000Z");
  });
});

describe("saudacao", () => {
  it("segue a hora no fuso da empresa", () => {
    expect(saudacao(new Date("2026-10-31T12:00:00Z"), "America/Sao_Paulo")).toBe("Bom dia");
    expect(saudacao(new Date("2026-10-31T18:00:00Z"), "America/Sao_Paulo")).toBe("Boa tarde");
    expect(saudacao(new Date("2026-10-31T02:00:00Z"), "America/Sao_Paulo")).toBe("Boa noite");
  });
});

describe("esperandoResposta", () => {
  it("só conversa aberta em que o cliente falou por último, a mais antiga primeiro", () => {
    const lista = esperandoResposta([
      conversa({ id: "respondida", last_inbound_at: "2026-10-31T10:00:00Z", last_outbound_at: "2026-10-31T11:00:00Z" }),
      conversa({ id: "nova", last_inbound_at: "2026-10-31T12:00:00Z" }),
      conversa({ id: "antiga", last_inbound_at: "2026-10-31T09:00:00Z", last_outbound_at: "2026-10-31T08:00:00Z" }),
      conversa({ id: "ia", status: "ai_handling", last_inbound_at: "2026-10-31T09:30:00Z" }),
      conversa({ id: "grupo", is_group: true, last_inbound_at: "2026-10-31T09:30:00Z" }),
      conversa({ id: "fechada", status: "closed", last_inbound_at: "2026-10-31T09:30:00Z" }),
    ]);
    expect(lista.map((c) => c.id)).toEqual(["antiga", "nova"]);
  });
});

describe("blocosDaInterface", () => {
  it("interface completa mostra todos os blocos, sem olhar as portas", () => {
    expect(blocosDaInterface(false, []).size).toBe(6);
  });

  it("recorte só com Produtos não deixa bloco nenhum", () => {
    expect(blocosDaInterface(true, ["/app/products", "/app/settings/profile"]).size).toBe(0);
  });

  it("recorte com Conversas e Funis mostra o que é deles", () => {
    expect([...blocosDaInterface(true, ["/app/inbox", "/app/kanban"])].sort()).toEqual(["conversas", "meta", "parados"]);
  });
});

describe("base E: período do Início", () => {
  const FUSO = "America/Sao_Paulo";
  // Quinta-feira, 12/11/2026, 15h em Brasília.
  const agora = new Date("2026-11-12T18:00:00.000Z");

  it("valor estranho na URL vira hoje", () => {
    expect(lerPeriodoDoInicio(undefined)).toBe("hoje");
    expect(lerPeriodoDoInicio("ano")).toBe("hoje");
    expect(lerPeriodoDoInicio(["semana", "mes"])).toBe("semana");
    expect(lerPeriodoDoInicio("mes")).toBe("mes");
  });

  it("hoje começa à meia-noite do fuso e compara com ontem até a mesma hora", () => {
    const j = janelaDoInicio("hoje", agora, FUSO);
    expect(j.de.toISOString()).toBe("2026-11-12T03:00:00.000Z");
    expect(j.fim.toISOString()).toBe("2026-11-13T03:00:00.000Z");
    // 15 horas decorridas: a comparação é ontem, da meia-noite até as 15h.
    expect(j.anteriorDe.toISOString()).toBe("2026-11-11T03:00:00.000Z");
    expect(j.anteriorAte.toISOString()).toBe("2026-11-11T18:00:00.000Z");
  });

  it("a semana começa na segunda-feira", () => {
    const j = janelaDoInicio("semana", agora, FUSO);
    expect(j.de.toISOString()).toBe("2026-11-09T03:00:00.000Z");
    expect(j.fim.toISOString()).toBe("2026-11-16T03:00:00.000Z");
    // Contra a semana passada, da segunda até a quinta às 15h.
    expect(j.anteriorDe.toISOString()).toBe("2026-11-02T03:00:00.000Z");
    expect(j.anteriorAte.toISOString()).toBe("2026-11-05T18:00:00.000Z");
  });

  it("no domingo a semana ainda é a que começou na segunda anterior", () => {
    const domingo = new Date("2026-11-15T18:00:00.000Z");
    expect(janelaDoInicio("semana", domingo, FUSO).de.toISOString()).toBe("2026-11-09T03:00:00.000Z");
  });

  it("o mês começa no dia 1 e termina no último dia", () => {
    const j = janelaDoInicio("mes", agora, FUSO);
    expect(j.de.toISOString()).toBe("2026-11-01T03:00:00.000Z");
    expect(j.fim.toISOString()).toBe("2026-12-01T03:00:00.000Z");
    // Contra outubro, do dia 1 até o dia 12 às 15h.
    expect(j.anteriorDe.toISOString()).toBe("2026-10-01T03:00:00.000Z");
    expect(j.anteriorAte.toISOString()).toBe("2026-10-12T18:00:00.000Z");
  });

  it("no dia 31, a comparação com um mês de 30 dias não invade o mês de agora", () => {
    const j = janelaDoInicio("mes", new Date("2026-10-31T18:00:00.000Z"), FUSO);
    expect(j.anteriorDe.toISOString()).toBe("2026-09-01T03:00:00.000Z");
    expect(j.anteriorAte.toISOString()).toBe(j.de.toISOString());
  });

  it("a variação é em porcentagem inteira, e sem base de comparação não há variação", () => {
    expect(variacao(23, 17)).toBe(35);
    expect(variacao(8, 10)).toBe(-20);
    expect(variacao(5, 5)).toBe(0);
    expect(variacao(300, 0)).toBeNull();
  });
});
