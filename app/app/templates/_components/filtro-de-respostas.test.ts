/**
 * O FILTRO DA BIBLIOTECA (base E, Etapa 3): a busca e o "Só minhas" recortam o
 * que a tela já carregou, sem ir ao servidor e sem mexer na ordem.
 */
import { describe, expect, it } from "vitest";

import { casaComABusca, ehRecorte, filtrarRespostas } from "./filtro-de-respostas";

const RESPOSTAS = [
  { id: "1", title: "Boas-vindas", body: "Oi {{primeiro_nome}}, tudo bem?", shortcut: "oi", owner_user_id: "u1" },
  { id: "2", title: "Tabela de preços", body: "Segue a tabela.", shortcut: "/preco", owner_user_id: null },
  { id: "3", title: "Endereço", body: "Rua das Flores, 120.", shortcut: null, owner_user_id: "u2" },
];

const ids = (lista: Array<{ id: string }>) => lista.map((resposta) => resposta.id);
const buscar = (busca: string) =>
  ids(filtrarRespostas(RESPOSTAS, { busca, soMinhas: false, usuario: "u1" }));

describe("a busca da biblioteca", () => {
  it("vazia (ou só espaço) não tira nada, e a ordem é a que chegou", () => {
    expect(buscar("")).toEqual(["1", "2", "3"]);
    expect(buscar("   ")).toEqual(["1", "2", "3"]);
  });

  it("acha pelo título sem depender de acento nem de caixa", () => {
    expect(buscar("precos")).toEqual(["2"]);
    expect(buscar("ENDERECO")).toEqual(["3"]);
  });

  it("acha pelo texto da mensagem", () => {
    expect(buscar("flores")).toEqual(["3"]);
  });

  it("acha pelo atalho, com ou sem a barra, tenha ele sido gravado com barra ou não", () => {
    expect(buscar("/oi")).toEqual(["1"]);
    expect(buscar("oi")).toEqual(["1"]);
    expect(buscar("/preco")).toEqual(["2"]);
    expect(buscar("preco")).toEqual(["2"]);
  });

  it("só a barra mostra as respostas que têm atalho", () => {
    expect(buscar("/")).toEqual(["1", "2"]);
  });

  it("o que não casa com nada devolve lista vazia", () => {
    expect(buscar("nada disso")).toEqual([]);
    expect(casaComABusca(RESPOSTAS[2]!, "/oi")).toBe(false);
  });
});

describe("o filtro 'Só minhas'", () => {
  it("fica só o pessoal de quem está na tela: nem o da equipe, nem o de outra pessoa", () => {
    expect(ids(filtrarRespostas(RESPOSTAS, { busca: "", soMinhas: true, usuario: "u1" }))).toEqual(["1"]);
    expect(ids(filtrarRespostas(RESPOSTAS, { busca: "", soMinhas: true, usuario: "u2" }))).toEqual(["3"]);
  });

  it("soma com a busca", () => {
    expect(ids(filtrarRespostas(RESPOSTAS, { busca: "tabela", soMinhas: true, usuario: "u1" }))).toEqual([]);
  });
});

describe("recorte", () => {
  it("é recorte quando a busca tem texto ou o 'Só minhas' está ligado", () => {
    expect(ehRecorte({ busca: "", soMinhas: false })).toBe(false);
    expect(ehRecorte({ busca: "  ", soMinhas: false })).toBe(false);
    expect(ehRecorte({ busca: "oi", soMinhas: false })).toBe(true);
    expect(ehRecorte({ busca: "", soMinhas: true })).toBe(true);
  });
});
