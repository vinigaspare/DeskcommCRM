/**
 * O teste do provedor personalizado lê a resposta de um endereço que a EMPRESA
 * escolheu. Dois limites valem para essa leitura, e este arquivo mede os dois:
 *
 *  1. o corpo tem teto de bytes, contado em fluxo: passou do teto, a leitura
 *     para e o teste devolve `resposta_grande_demais`, sem ter lido o resto;
 *  2. o prazo cobre o corpo inteiro, e não só a chegada dos cabeçalhos: um
 *     endereço que manda o cabeçalho e segura o corpo não prende a requisição.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { TETO_DA_RESPOSTA_CUSTOM_BYTES, validateCustomKey } from "@/lib/ai/provider-validators";

/** O teto escrito aqui, e não lido do módulo: o caso não pode mudar junto com o código. */
const UM_MB = 1024 * 1024;

// A régua de destino resolve o nome antes de a chave sair; aqui ele resolve para
// um IP público fixo, sem depender da rede de quem roda o teste.
vi.mock("node:dns/promises", () => {
  const lookup = vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]);
  return { lookup, default: { lookup } };
});

const ENDERECO = "https://gateway.exemplo/v1";
const PEDACO = 64 * 1024;

/** Corpo em fluxo que conta quantos pedaços o servidor chegou a puxar. */
function corpoSemFim(totalDePedacos: number) {
  const estado = { puxados: 0, cancelado: false };
  const corpo = new ReadableStream<Uint8Array>({
    pull(c) {
      if (estado.puxados >= totalDePedacos) {
        c.close();
        return;
      }
      estado.puxados += 1;
      c.enqueue(new Uint8Array(PEDACO).fill(0x20));
    },
    cancel() {
      estado.cancelado = true;
    },
  });
  return { corpo, estado };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("o corpo da resposta do provedor personalizado tem teto", () => {
  it("resposta maior que o teto, sem content-length: recusa e para de ler", async () => {
    const totalDePedacos = (4 * UM_MB) / PEDACO;
    const { corpo, estado } = corpoSemFim(totalDePedacos);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(corpo, { status: 200 })));

    const r = await validateCustomKey("sk-x", ENDERECO);

    expect(r).toEqual({ ok: false, error: "resposta_grande_demais" });
    expect(estado.cancelado).toBe(true);
    expect(estado.puxados).toBeLessThan(totalDePedacos);
  });

  it("content-length declarado acima do teto: recusa sem ler o corpo", async () => {
    const { corpo, estado } = corpoSemFim(4);
    const res = new Response(corpo, {
      status: 200,
      headers: { "content-length": String(UM_MB + 1) },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(res));

    expect(await validateCustomKey("sk-x", ENDERECO)).toEqual({ ok: false, error: "resposta_grande_demais" });
    // O fluxo puxa um pedaço sozinho ao nascer; a leitura do validador não puxa nenhum.
    expect(estado.puxados).toBeLessThanOrEqual(1);
    expect(estado.cancelado).toBe(true);
  });

  it("o teto é de 1 MB", () => {
    expect(TETO_DA_RESPOSTA_CUSTOM_BYTES).toBe(UM_MB);
  });

  it("catálogo de tamanho normal continua lido como antes", async () => {
    const catalogo = JSON.stringify({ data: Array.from({ length: 200 }, (_, i) => ({ id: `modelo-${i}` })) });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(catalogo, { status: 200 })));

    const r = await validateCustomKey("sk-x", ENDERECO);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.models).toHaveLength(200);
  });
});

describe("o prazo do provedor personalizado cobre o corpo", () => {
  it("cabeçalho chega e o corpo nunca termina: o prazo encerra a leitura", async () => {
    // O prazo de 10 s vira 30 ms, sem relógio falso: o sinal é o mesmo objeto que
    // o `fetch` recebe, e quem o aborta é o relógio de verdade.
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const c = new AbortController();
      setTimeout(() => c.abort(new DOMException("prazo", "TimeoutError")), 30);
      return c.signal;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        // Um `fetch` de verdade derruba o corpo quando o sinal dele é abortado.
        const corpo = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode('{"data":['));
            init?.signal?.addEventListener("abort", () => c.error(init.signal?.reason));
          },
        });
        return new Response(corpo, { status: 200 });
      }),
    );

    const r = await validateCustomKey("sk-x", ENDERECO);
    expect(r.ok).toBe(false);
  }, 3_000);
});
