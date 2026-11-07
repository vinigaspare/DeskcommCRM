import { describe, expect, it } from "vitest";

import { blocosDaInterface, esperandoResposta, limitesDoDia, saudacao, type ConversaCrua } from "./inicio";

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
