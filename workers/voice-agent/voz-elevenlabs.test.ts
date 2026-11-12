/**
 * A fala pela ElevenLabs: frase completa vira um pedido, na ordem; narração de
 * ferramenta nunca vira fala; e a interrupção descarta o que ainda não tocou.
 */
import { describe, expect, it, vi } from "vitest";

import { FalaElevenLabs, limparParaFalar, separarFrases } from "./voz-elevenlabs";

function respostaDeAudio(bytes: number[]) {
  return new Response(new Uint8Array(bytes), { status: 200, headers: { "Content-Type": "audio/basic" } });
}

const esperar = () => new Promise((r) => setTimeout(r, 0));

describe("separarFrases", () => {
  it("corta no fim de frase e guarda o resto", () => {
    expect(separarFrases("Olá, Ana! Tudo bem? Estou lig")).toEqual({ prontas: ["Olá, Ana!", "Tudo bem?"], resto: "Estou lig" });
  });

  it("frase longa sem ponto corta na última vírgula", () => {
    const longa = `${"palavra ".repeat(12)}, ${"outra ".repeat(20)}`;
    const { prontas, resto } = separarFrases(longa);
    expect(prontas).toHaveLength(1);
    expect(prontas[0]!.endsWith(",")).toBe(true);
    expect(resto.startsWith("outra")).toBe(true);
  });
});

describe("limparParaFalar", () => {
  it("tira a ferramenta narrada", () => {
    expect(limparParaFalar("Até mais! (functions.encerrar_chamada)", ["encerrar_chamada"])).toBe("Até mais!");
    expect(limparParaFalar("Tchau {chamar função: registrar_resultado}", ["registrar_resultado"])).toBe("Tchau");
  });
});

describe("FalaElevenLabs", () => {
  it("pede uma fala por frase, em μ-law 8 kHz, na ordem, e conta os caracteres", async () => {
    const pedidos: string[] = [];
    const f = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toContain("/v1/text-to-speech/voz-1/stream?output_format=ulaw_8000");
      expect((init.headers as Record<string, string>)["xi-api-key"]).toBe("chave");
      const corpo = JSON.parse(init.body as string) as { text: string; model_id: string };
      pedidos.push(corpo.text);
      expect(corpo.model_id).toBe("eleven_flash_v2_5");
      return respostaDeAudio([pedidos.length]);
    });
    const tocado: number[] = [];
    const fala = new FalaElevenLabs({ apiKey: "chave", voiceId: "voz-1" }, (b) => tocado.push(...b), {
      ferramentas: [],
      callId: "c",
      fetch: f as never,
    });
    fala.chegouTexto("Olá! Tudo ");
    fala.chegouTexto("bem? Já volto");
    fala.terminouResposta();
    for (let i = 0; i < 20 && fala.ocupada; i += 1) await esperar();
    expect(pedidos).toEqual(["Olá!", "Tudo bem?", "Já volto"]);
    expect(tocado).toEqual([1, 2, 3]);
    expect(fala.caracteres).toBe("Olá!".length + "Tudo bem?".length + "Já volto".length);
    expect(fala.ocupada).toBe(false);
  });

  it("a frase seguinte é pedida enquanto a anterior toca, nunca mais de duas abertas", async () => {
    const pedidos: string[] = [];
    let soltarPrimeira: () => void = () => undefined;
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const texto = (JSON.parse(init.body as string) as { text: string }).text;
      pedidos.push(texto);
      if (texto === "Um.") {
        // A primeira frase toca devagar: o fluxo só termina quando o teste soltar.
        const corpo = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new Uint8Array([1]));
            soltarPrimeira = () => c.close();
          },
        });
        return new Response(corpo, { status: 200 });
      }
      return respostaDeAudio([2]);
    });
    const fala = new FalaElevenLabs({ apiKey: "k", voiceId: "v" }, () => undefined, { ferramentas: [], callId: "c", fetch: f as never });
    fala.chegouTexto("Um. Dois. Três. ");
    for (let i = 0; i < 10; i += 1) await esperar();
    expect(pedidos).toEqual(["Um.", "Dois."]);
    soltarPrimeira();
    for (let i = 0; i < 20 && fala.ocupada; i += 1) await esperar();
    expect(pedidos).toEqual(["Um.", "Dois.", "Três."]);
  });

  it("interromper descarta o que ainda não tocou", async () => {
    let soltar: () => void = () => undefined;
    const pedidos: string[] = [];
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      pedidos.push((JSON.parse(init.body as string) as { text: string }).text);
      if (pedidos.length === 1) await new Promise<void>((r) => (soltar = r));
      return respostaDeAudio([9]);
    });
    const tocado: number[] = [];
    const fala = new FalaElevenLabs({ apiKey: "k", voiceId: "v" }, (b) => tocado.push(...b), {
      ferramentas: [],
      callId: "c",
      fetch: f as never,
    });
    fala.chegouTexto("Primeira frase. Segunda frase. ");
    await esperar();
    fala.interromper();
    soltar();
    for (let i = 0; i < 20 && fala.ocupada; i += 1) await esperar();
    expect(pedidos).toEqual(["Primeira frase."]);
    expect(tocado).toEqual([]);
  });
});
