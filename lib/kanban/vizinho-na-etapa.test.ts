/**
 * A função pura do #2545 — os casos que o quadro não alcança sozinho.
 *
 * O teste de integração (tests/unit/arrastar-le-o-updated-at-do-cache.test.tsx)
 * mede o `position_in_stage` que sai no POST /move. Aqui ficam as bordas da
 * conta em si, que na tela só aparecem numa combinação difícil de montar:
 * topo da coluna, empate JÁ gravado no banco, empate entre dois visíveis, cache
 * frio e `before` fora do cache.
 *
 * A régua de todas elas é uma só: o valor devolvido, passado ao `midpoint`, não
 * pode ser a posição que outro card da etapa já tem.
 */
import { describe, expect, it } from "vitest";

import { midpoint } from "./fractional-indexing";
import {
  posicaoDeBaixoNaEtapa,
  posicaoNoFimDaEtapa,
  posicaoNoFimDaEtapaPaginada,
  proximoNaEtapaInteira,
} from "./vizinho-na-etapa";

type Card = { id: string; position_in_stage: number };

const card = (id: string, pos: number): Card => ({ id, position_in_stage: pos });

const ARRASTADO = "d";

describe("proximoNaEtapaInteira", () => {
  it("sem cache do quadro devolve o vizinho visível de baixo (o after de antes)", () => {
    const abaixo = card("b", 2000);
    expect(proximoNaEtapaInteira(card("a", 1000), abaixo, null, ARRASTADO)).toBe(abaixo);
  });

  it("com o de cima fora do cache devolve o visível de baixo, nunca uma posição nova", () => {
    const abaixo = card("b", 2000);
    // `acima` não está na etapa inteira: cache velho, card recém-criado fora do
    // quadro. A degradação é o comportamento de sempre, não um chute.
    expect(proximoNaEtapaInteira(card("sumiu", 1000), abaixo, [abaixo], ARRASTADO)).toBe(abaixo);
  });

  it("solto no topo devolve o primeiro card da etapa inteira, escondido ou não", () => {
    const primeiro = card("oculto", 500);
    const visivel = card("a", 1000);
    expect(proximoNaEtapaInteira(null, visivel, [primeiro, visivel], ARRASTADO)).toBe(primeiro);
  });

  it("no fim devolve o próximo da etapa inteira depois do de cima", () => {
    const acima = card("a", 1000);
    const oculto = card("b", 2000);
    expect(proximoNaEtapaInteira(acima, null, [acima, oculto], ARRASTADO)).toBe(oculto);
    expect(midpoint(acima.position_in_stage, oculto.position_in_stage)).toBe(1500);
  });

  it("entre dois visíveis devolve o escondido do MEIO, não o visível de baixo", () => {
    // A variante da #2545: A (1000) e C (3000) visíveis, B (2000) escondido.
    // Com o `after` visível, `midpoint(1000, 3000)` = 2000 — a posição de B.
    const acima = card("a", 1000);
    const oculto = card("b", 2000);
    const visivel = card("c", 3000);
    const devolvido = proximoNaEtapaInteira(acima, visivel, [acima, oculto, visivel], ARRASTADO);
    expect(devolvido).toBe(oculto);
    expect(midpoint(acima.position_in_stage, oculto.position_in_stage)).toBe(1500);
  });

  it("card escondido EMPATADO com o de cima é pulado (empate já gravado não vira NaN)", () => {
    const acima = card("a", 1000);
    const empatado = card("empatado", 1000);
    const visivel = card("b", 2000);
    const devolvido = proximoNaEtapaInteira(acima, visivel, [acima, empatado, visivel], ARRASTADO);
    expect(devolvido).toBe(visivel);
    expect(midpoint(acima.position_in_stage, visivel.position_in_stage)).toBe(1500);
  });

  it("empate entre dois VISÍVEIS continua cancelando: devolve o de baixo e o midpoint dá NaN", () => {
    const acima = card("a", 1000);
    const visivelEmpatado = card("b", 1000);
    const devolvido = proximoNaEtapaInteira(
      acima,
      visivelEmpatado,
      [acima, visivelEmpatado],
      ARRASTADO,
    );
    expect(devolvido).toBe(visivelEmpatado);
    expect(midpoint(acima.position_in_stage, visivelEmpatado.position_in_stage)).toBeNaN();
  });

  it("o card arrastado sai da conta (senão o vizinho dele mesmo seria o destino)", () => {
    const acima = card("a", 1000);
    const arrastado = card(ARRASTADO, 1500);
    expect(proximoNaEtapaInteira(acima, null, [acima, arrastado], ARRASTADO)).toBeNull();
  });

  it("etapa sem nenhum outro card devolve null (midpoint(null, null) = 1000, como sempre)", () => {
    expect(proximoNaEtapaInteira(null, null, [card(ARRASTADO, 1000)], ARRASTADO)).toBeNull();
    expect(midpoint(null, null)).toBe(1000);
  });

  it("não reordena a lista do cache: a etapa inteira entra e sai na mesma ordem", () => {
    const etapa = [card("b", 2000), card("a", 1000), card("c", 3000)];
    const antes = etapa.map((l) => l.id);
    proximoNaEtapaInteira(card("a", 1000), null, etapa, ARRASTADO);
    expect(etapa.map((l) => l.id)).toEqual(antes);
  });
});

describe("posicaoNoFimDaEtapa", () => {
  it("etapa vazia: 1000, a posição de quem chega primeiro", () => {
    expect(posicaoNoFimDaEtapa([], ARRASTADO)).toBe(1000);
  });

  it("depois do ÚLTIMO da etapa inteira, mesmo fora de ordem", () => {
    expect(posicaoNoFimDaEtapa([card("c", 3000), card("a", 1000), card("b", 5000)], ARRASTADO)).toBe(6000);
  });

  it("o próprio card sai da conta: mover para a etapa em que ele já é o último não o empurra", () => {
    expect(posicaoNoFimDaEtapa([card("a", 1000), card(ARRASTADO, 9000)], ARRASTADO)).toBe(2000);
  });
});

describe("posicaoDeBaixoNaEtapa — o quadro paginado (migration 9976)", () => {
  const comVizinho = (id: string, pos: number, seguinte: number | null) => ({
    ...card(id, pos),
    posicao_seguinte: seguinte,
  });

  it("⭐ entre dois visíveis com um escondido no meio, o de baixo é o escondido", () => {
    // a=1000, escondido=1500 (filtro), b=2000. A média ia em 1500, em cima dele.
    const abaixo = posicaoDeBaixoNaEtapa(comVizinho("a", 1000, 1500), card("b", 2000), 1000);
    expect(abaixo).toBe(1500);
    expect(midpoint(1000, abaixo)).toBe(1250);
  });

  it("⭐ no fim da página, com a coluna maior do que veio, o de baixo é o próximo não carregado", () => {
    expect(posicaoDeBaixoNaEtapa(comVizinho("a", 50_000, 51_000), null, 1000)).toBe(51_000);
  });

  it("no topo, a primeira posição da etapa inteira", () => {
    expect(posicaoDeBaixoNaEtapa(null, card("b", 5000), 1000)).toBe(1000);
  });

  it("o visível vence quando é menor (card solto ali depois da leitura)", () => {
    expect(posicaoDeBaixoNaEtapa(comVizinho("a", 1000, 2000), card("novo", 1500), 1000)).toBe(1500);
  });

  it("empate entre visíveis continua cancelando (NaN), como antes", () => {
    const abaixo = posicaoDeBaixoNaEtapa(comVizinho("a", 1000, 3000), card("b", 1000), 1000);
    expect(Number.isNaN(midpoint(1000, abaixo))).toBe(true);
  });

  it("sem os números do banco, é o vizinho visível de sempre", () => {
    expect(posicaoDeBaixoNaEtapa(card("a", 1000), card("b", 2000), undefined)).toBe(2000);
    expect(posicaoDeBaixoNaEtapa(card("a", 1000), null, undefined)).toBeNull();
  });

  it("um posicao_seguinte velho (menor que o de cima) é ignorado", () => {
    expect(posicaoDeBaixoNaEtapa(comVizinho("a", 5000, 4000), card("b", 6000), 1000)).toBe(6000);
  });
});

describe("posicaoNoFimDaEtapaPaginada", () => {
  it("⭐ depois do último da etapa INTEIRA, não do último carregado", () => {
    expect(posicaoNoFimDaEtapaPaginada(120_000, [card("a", 1000), card("b", 2000)], ARRASTADO)).toBe(
      121_000,
    );
  });

  it("um card recém-solto depois do último conhecido também conta", () => {
    expect(posicaoNoFimDaEtapaPaginada(2000, [card("a", 9000)], ARRASTADO)).toBe(10_000);
  });

  it("etapa vazia: a posição inicial", () => {
    expect(posicaoNoFimDaEtapaPaginada(null, [], ARRASTADO)).toBe(midpoint(null, null));
  });
});
