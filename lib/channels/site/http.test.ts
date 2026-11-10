// @vitest-environment node
/**
 * O limite do chat do site: o IP que conta é o que a borda escreveu, e as ações
 * que criam coisa no CRM têm, além do teto por IP, um teto do canal inteiro.
 *
 * O contador é o de verdade (memória do processo, sem Redis no teste).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TETO_DO_CANAL_POR_MINUTO, passouDoLimite } from "./http";

const hdr = (xff: string) => new Headers({ "x-forwarded-for": xff });

beforeEach(() => {
  vi.useFakeTimers();
  // Começo de um minuto: a janela fixa de 60 s não vira no meio do caso.
  vi.setSystemTime(new Date("2026-11-09T12:00:00.000Z"));
  vi.stubEnv("IP_DO_CLIENTE_HEADER", "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("passouDoLimite — teto do canal", () => {
  it("trocar de IP a cada pedido não passa do teto do canal na ação que cria conversa", async () => {
    const teto = TETO_DO_CANAL_POR_MINUTO.conversa!;
    const vereditos: boolean[] = [];
    for (let i = 0; i < teto + 5; i++) {
      vereditos.push(await passouDoLimite("chave-a", hdr(`198.51.100.${i % 250}, 203.0.113.${i % 250}`), "conversa", 5));
    }
    expect(vereditos.slice(0, teto).every((v) => v === false)).toBe(true);
    expect(vereditos.slice(teto).every((v) => v === true)).toBe(true);
  });

  it("o teto do canal é por canal: outro site segue atendendo", async () => {
    const teto = TETO_DO_CANAL_POR_MINUTO.conversa!;
    for (let i = 0; i < teto + 1; i++) await passouDoLimite("chave-b", hdr(`203.0.113.${i}`), "conversa", 5);
    expect(await passouDoLimite("chave-c", hdr("203.0.113.1"), "conversa", 5)).toBe(false);
  });

  it("quem estourou o próprio balde não gasta o do canal", async () => {
    for (let i = 0; i < 200; i++) await passouDoLimite("chave-d", hdr("203.0.113.9"), "conversa", 5);
    // Um só IP insistindo: os outros visitantes do mesmo site continuam entrando.
    expect(await passouDoLimite("chave-d", hdr("203.0.113.10"), "conversa", 5)).toBe(false);
  });

  it("ler não tem teto do canal (todo widget aberto lê)", async () => {
    for (let i = 0; i < 400; i++) {
      expect(await passouDoLimite("chave-e", hdr(`198.51.100.${i % 250}, 203.0.113.${i % 250}`), "ler", 60)).toBe(false);
    }
  });
});

describe("passouDoLimite — o IP é o da borda", () => {
  it("escrever outro primeiro salto no x-forwarded-for não dá balde novo", async () => {
    const vereditos: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      // O Nginx acrescenta o cliente real à direita; à esquerda vai o que o visitante mandou.
      vereditos.push(await passouDoLimite("chave-f", hdr(`198.51.100.${i}, 203.0.113.50`), "conversa", 5));
    }
    expect(vereditos).toEqual([false, false, false, false, false, true]);
  });

  it("IPv6 conta pelo /64: trocar o fim do endereço não dá balde novo", async () => {
    const vereditos: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      vereditos.push(await passouDoLimite("chave-g", hdr(`2804:14c:1:2::${(i + 1).toString(16)}`), "conversa", 5));
    }
    expect(vereditos).toEqual([false, false, false, false, false, true]);
  });
});
