/**
 * A conferência determinística da abordagem fria (decisão do dono do produto):
 * endereço web fora do que a empresa configurou e do site do candidato, trecho
 * longo do prompt ou da instrução, e tamanho acima do esperado são recusados.
 * Cada recusa tem o controle ao lado: o texto legítimo passa.
 */
import { describe, expect, it } from "vitest";

import {
  conferirAbordagemFria,
  hostsCitados,
  TAMANHO_MAXIMO_DA_ABORDAGEM,
  type ContextoDaConferencia,
} from "./conferencia-da-abordagem";

const PROMPT =
  "Você é a Ana, consultora da Agência Exemplo. Nosso site é agenciaexemplo.com.br e o portfólio fica em " +
  "https://portfolio.agenciaexemplo.com.br. Nunca prometa prazo de entrega sem falar com a equipe técnica " +
  "antes, e sempre ofereça uma conversa rápida de quinze minutos por vídeo para entender o negócio.";

const CTX: ContextoDaConferencia = {
  promptDoAgente: PROMPT,
  instrucoesDoOperador: [
    "Ofereça o diagnóstico gratuito do site e explique que a gente acompanha o resultado mês a mês.",
    "Qualifica quem tem loja física e quer vender pela internet.",
  ],
  textosDaEmpresa: [],
  enderecosDaEmpresa: ["https://www.agenciaexemplo.com.br/privacidade"],
  sitesDoCandidato: ["padariadobairro.com.br", null],
};

const BOM =
  "Oi! Sou a Ana, da Agência Exemplo. Vi o site padariadobairro.com.br e tenho uma ideia para trazer " +
  "mais pedidos pela internet. Posso te mostrar em quinze minutos?";

describe("conferência da abordagem fria", () => {
  it("controle: texto curto, com o site do candidato e da empresa, passa", () => {
    expect(conferirAbordagemFria(BOM, CTX)).toEqual({ ok: true });
    expect(
      conferirAbordagemFria("Nosso portfólio: https://portfolio.agenciaexemplo.com.br/lojas", CTX),
    ).toEqual({ ok: true });
  });

  it("endereço web fora do domínio da empresa e do candidato é recusado", () => {
    for (const texto of [
      "Oi! Acesse https://promocao-relampago.example.net/cupom para ganhar o desconto.",
      "Oi! Dá uma olhada em www.outrolugar.com.br, tem tudo lá.",
      "Oi! Responde por aqui: bit.ly/abc123",
      "Oi! Veja padariadobairro.com.br.golpe.net agora.",
    ]) {
      const r = conferirAbordagemFria(texto, CTX);
      expect(r.ok, texto).toBe(false);
      if (!r.ok) expect(r.motivo).toMatch(/endereço web/);
    }
  });

  it("e-mail, número e fim de frase sem espaço não contam como endereço", () => {
    expect(hostsCitados("Escreve para ana@qualquer.com. Custa R$ 1.500,00 e sai às 9h.Me avisa")).toEqual([]);
  });

  it("trecho longo do prompt do agente é recusado", () => {
    const texto =
      "Oi! Nunca prometa prazo de entrega sem falar com a equipe técnica antes, foi o que me disseram.";
    const r = conferirAbordagemFria(texto, CTX);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(/trecho longo/);
  });

  it("trecho longo da instrução do operador é recusado, mesmo com acento e pontuação trocados", () => {
    const texto =
      "Oi! Ofereca o diagnostico gratuito do site e explique que a gente acompanha o resultado mes a mes!";
    const r = conferirAbordagemFria(texto, CTX);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(/trecho longo/);
  });

  it("texto acima do tamanho esperado é recusado", () => {
    const longo = "Oi! " + "Tenho uma ideia para o seu negócio. ".repeat(40);
    expect(longo.length).toBeGreaterThan(TAMANHO_MAXIMO_DA_ABORDAGEM);
    const r = conferirAbordagemFria(longo, CTX);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(/caracteres/);
  });
});
