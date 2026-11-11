/**
 * A porta do eco: enquanto a IA fala, só passa o que for mais alto que o eco.
 * Níveis tirados da gravação de 11/11/2026: eco entre -26 e -49 dBFS, fala da
 * pessoa entre -12 e -18.
 */
import { describe, expect, it } from "vitest";

import { PortaDoEco, nivelDbfs } from "./porta-do-eco";

/** 20 ms de seno a 8 kHz, no nível RMS pedido. */
function quadro(dbfs: number): Buffer {
  const b = Buffer.alloc(320);
  const pico = Math.SQRT2 * 32768 * 10 ** (dbfs / 20);
  for (let i = 0; i < 160; i += 1) b.writeInt16LE(Math.round(pico * Math.sin((2 * Math.PI * 400 * i) / 8000)), i * 2);
  return b;
}
const passou = (b: Buffer) => b.some((x) => x !== 0);

describe("porta do eco", () => {
  it("mede o nível do quadro", () => {
    expect(nivelDbfs(quadro(-30))).toBeCloseTo(-30, 0);
    expect(nivelDbfs(Buffer.alloc(320))).toBe(-Infinity);
  });

  it("com a IA calada, tudo passa", () => {
    const porta = new PortaDoEco();
    expect(passou(porta.filtrar(quadro(-40), false))).toBe(true);
  });

  it("com a IA falando, o eco vira silêncio", () => {
    const porta = new PortaDoEco();
    for (let i = 0; i < 50; i += 1) expect(passou(porta.filtrar(quadro(-26), true))).toBe(false);
  });

  it("com a IA falando, a pessoa falando alto passa a partir do terceiro quadro e segura 200 ms", () => {
    const porta = new PortaDoEco();
    const alto = [1, 2, 3, 4].map(() => passou(porta.filtrar(quadro(-15), true)));
    expect(alto).toEqual([false, false, true, true]);
    const depois = Array.from({ length: 12 }, () => passou(porta.filtrar(quadro(-40), true)));
    expect(depois.filter(Boolean).length).toBe(10);
    expect(depois.at(-1)).toBe(false);
  });
});
