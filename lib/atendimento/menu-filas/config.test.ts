import { describe, expect, it } from "vitest";

import {
  CONFIG_PADRAO,
  lerConfigMenuFilas,
  menuFilasEntradaSchema,
  numeroDaResposta,
  opcoesVigentes,
  textoComOpcoes,
} from "./config";

const SETOR_A = "11111111-1111-4111-8111-111111111111";
const SETOR_B = "22222222-2222-4222-8222-222222222222";
const valida = {
  ativo: true,
  mensagem: "Com qual setor?",
  opcoes: [{ numero: 1, setor_id: SETOR_A }, { numero: 2, setor_id: SETOR_B }],
  mensagem_invalida: "Não entendi.",
};

describe("numeroDaResposta", () => {
  it.each([
    ["2", 2],
    [" 2 ", 2],
    ["2.", 2],
    ["2!", 2],
    ["opção 2", 2],
    ["Opcao 3", 3],
    ["1️⃣", 1],
  ])("%s é a escolha %d", (texto, numero) => {
    expect(numeroDaResposta(texto)).toBe(numero);
  });

  it.each(["0", "10", "quero 2 camisas", "2 por favor", "bom dia", "", "dois"])("%s não é escolha", (texto) => {
    expect(numeroDaResposta(texto)).toBeNull();
  });

  it("mensagem sem texto não é escolha", () => {
    expect(numeroDaResposta(null)).toBeNull();
  });
});

describe("a configuração", () => {
  it("aceita a configuração completa", () => {
    expect(menuFilasEntradaSchema.safeParse(valida).success).toBe(true);
  });

  it("recusa número fora de 1 a 9, número repetido e setor repetido", () => {
    expect(menuFilasEntradaSchema.safeParse({ ...valida, opcoes: [{ numero: 0, setor_id: SETOR_A }] }).success).toBe(false);
    expect(menuFilasEntradaSchema.safeParse({ ...valida, opcoes: [{ numero: 10, setor_id: SETOR_A }] }).success).toBe(false);
    expect(
      menuFilasEntradaSchema.safeParse({ ...valida, opcoes: [{ numero: 1, setor_id: SETOR_A }, { numero: 1, setor_id: SETOR_B }] }).success,
    ).toBe(false);
    expect(
      menuFilasEntradaSchema.safeParse({ ...valida, opcoes: [{ numero: 1, setor_id: SETOR_A }, { numero: 2, setor_id: SETOR_A }] }).success,
    ).toBe(false);
  });

  it("ligado exige opção e as duas mensagens; desligado não", () => {
    expect(menuFilasEntradaSchema.safeParse({ ...valida, opcoes: [] }).success).toBe(false);
    expect(menuFilasEntradaSchema.safeParse({ ...valida, mensagem: " " }).success).toBe(false);
    expect(menuFilasEntradaSchema.safeParse({ ...valida, mensagem_invalida: "" }).success).toBe(false);
    expect(menuFilasEntradaSchema.safeParse({ ...CONFIG_PADRAO }).success).toBe(true);
  });

  it("nasce desligado, e jsonb quebrado não liga nada", () => {
    expect(lerConfigMenuFilas(null)).toEqual(CONFIG_PADRAO);
    expect(lerConfigMenuFilas({ menu_filas: { ...valida, ativo: "true" } }).ativo).toBe(false);
    expect(lerConfigMenuFilas({ menu_filas: { ...valida, opcoes: [] } }).ativo).toBe(false);
    expect(lerConfigMenuFilas({ menu_filas: valida }).ativo).toBe(true);
  });
});

describe("o texto que o cliente lê", () => {
  it("setor sem atendente ativo não vira opção", () => {
    const opcoes = opcoesVigentes(
      { opcoes: [{ numero: 1, setor_id: SETOR_A }, { numero: 2, setor_id: SETOR_B }] },
      [{ id: SETOR_A, name: "Vendas", membrosAtivos: 0 }, { id: SETOR_B, name: "Suporte", membrosAtivos: 1 }],
    );
    expect(opcoes.map((o) => o.nome)).toEqual(["Suporte"]);
  });

  it("a opção de setor apagado sai, e a lista vem por número", () => {
    const opcoes = opcoesVigentes(
      { opcoes: [{ numero: 3, setor_id: SETOR_B }, { numero: 1, setor_id: SETOR_A }, { numero: 2, setor_id: "33333333-3333-4333-8333-333333333333" }] },
      [{ id: SETOR_A, name: "Vendas", membrosAtivos: 2 }, { id: SETOR_B, name: "Suporte", membrosAtivos: 1 }],
    );
    expect(textoComOpcoes("Com qual setor?", opcoes)).toBe("Com qual setor?\n\n1 - Vendas\n3 - Suporte");
  });
});
