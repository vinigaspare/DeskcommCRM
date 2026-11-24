import { describe, expect, it } from "vitest";

import { campoPreenchido, camposDoContatoParaMostrar } from "./campos-do-contato-no-negocio";

const DEFS = [
  { key: "utm_source", label: "UTM source" },
  { key: "formacao", label: "Formação" },
  { key: "quiz", label: "Quiz" },
  { key: "observacoes", label: "Observações" },
];

const chaves = (lista: { key: string }[]) => lista.map((c) => c.key);

describe("campoPreenchido", () => {
  it("ausente, null, texto em branco e lista vazia são vazios", () => {
    for (const v of [undefined, null, "", "   ", []]) expect(campoPreenchido(v)).toBe(false);
  });

  it("false e 0 são resposta, não ausência dela", () => {
    for (const v of [false, 0, "azul", ["a"], true, 12]) expect(campoPreenchido(v)).toBe(true);
  });
});

describe("camposDoContatoParaMostrar", () => {
  it("por padrão mostra só os preenchidos, na ordem em que o funil declara", () => {
    const gravados = { observacoes: "ligar à tarde", utm_source: "instagram" };
    const r = camposDoContatoParaMostrar(DEFS, gravados, gravados, new Set(), false);
    expect(chaves(r.campos)).toEqual(["utm_source", "observacoes"]);
    expect(r.vazios).toBe(2);
  });

  it("com os vazios ligados mostra todos, na ordem declarada", () => {
    const gravados = { observacoes: "x" };
    const r = camposDoContatoParaMostrar(DEFS, gravados, gravados, new Set(), true);
    expect(chaves(r.campos)).toEqual(["utm_source", "formacao", "quiz", "observacoes"]);
    expect(r.vazios).toBe(3);
  });

  it("apagar no rascunho não faz o campo sumir antes de salvar: o critério é o gravado", () => {
    const gravados = { formacao: "Medicina" };
    const rascunho = { formacao: "" };
    const r = camposDoContatoParaMostrar(DEFS, gravados, rascunho, new Set(), false);
    expect(chaves(r.campos)).toEqual(["formacao"]);
  });

  it("o campo vazio que a pessoa acabou de preencher continua à vista ao esconder os vazios", () => {
    const gravados = {};
    const rascunho = { quiz: "B" };
    const r = camposDoContatoParaMostrar(DEFS, gravados, rascunho, new Set(["quiz"]), false);
    expect(chaves(r.campos)).toEqual(["quiz"]);
    expect(r.vazios).toBe(3);
  });

  it("a condição mostrar_quando é julgada na lista inteira, antes do corte dos vazios", () => {
    // `detalhe` só aparece quando `tem_quiz` = sim. Com `tem_quiz` VAZIO, cortar
    // antes deixaria `detalhe` sem quem manda nele — e a régua leria isso como
    // "mostrar". Julgado antes, ele continua escondido.
    const defs = [
      { key: "tem_quiz", label: "Fez o quiz?" },
      {
        key: "detalhe",
        label: "Detalhe do quiz",
        mostrar_quando: { campo: "tem_quiz", operador: "igual", valor: "sim" },
      },
    ];
    const gravados = { detalhe: "resposta antiga" };
    const r = camposDoContatoParaMostrar(defs, gravados, gravados, new Set(), false);
    expect(chaves(r.campos)).toEqual([]);
  });
});
