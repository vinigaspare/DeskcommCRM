import { describe, expect, it } from "vitest";

import { CAMPOS_PADRAO, lerEscolha, quantasMudaram } from "./campos-do-cartao";

describe("Campos do cartão — a escolha guardada no navegador", () => {
  it("⭐ sem nada guardado, o cartão mostra tudo o que já mostrava", () => {
    expect(lerEscolha(null)).toEqual(CAMPOS_PADRAO);
    expect(Object.values(CAMPOS_PADRAO).every(Boolean)).toBe(true);
  });

  it("aplica só as chaves conhecidas e booleanas", () => {
    const escolha = lerEscolha(
      JSON.stringify({ telefone: false, ultimaMensagem: false, inventada: false, valor: "não" }),
    );
    expect(escolha.telefone).toBe(false);
    expect(escolha.ultimaMensagem).toBe(false);
    expect(escolha.valor).toBe(true);
    expect(escolha).not.toHaveProperty("inventada");
  });

  it("JSON quebrado nunca esvazia o cartão", () => {
    expect(lerEscolha("{nao é json")).toEqual(CAMPOS_PADRAO);
    expect(lerEscolha("null")).toEqual(CAMPOS_PADRAO);
  });

  it("conta quantas chaves saíram do padrão", () => {
    expect(quantasMudaram(CAMPOS_PADRAO)).toBe(0);
    expect(quantasMudaram({ ...CAMPOS_PADRAO, telefone: false, canal: false })).toBe(2);
  });
});
