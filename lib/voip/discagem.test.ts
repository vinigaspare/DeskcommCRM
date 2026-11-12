/**
 * A string de discagem do Asterisk compartilhado: o número só tem dígitos (com
 * `+` opcional), no tamanho do E.164, e o tronco é o derivado da organização.
 * A régua vale no schema da rota e de novo no `originateCall`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { createCallSchema } from "@/lib/schemas/calls";

import { answerChannel, continueDialplan, hangupChannel, originateCall, setChannelVariable } from "./ariClient";
import { nomeDoEndpoint, numeroDeDestino, troncoDaOrganizacao } from "./discagem";

const ORG = "11111111-2222-4333-8444-555555555555";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("numeroDeDestino", () => {
  it("aceita dígitos com + opcional, e tira só os separadores de leitura", () => {
    expect(numeroDeDestino("+5511999998888")).toBe("+5511999998888");
    expect(numeroDeDestino("5511999998888")).toBe("5511999998888");
    expect(numeroDeDestino("+55 (11) 99999-8888")).toBe("+5511999998888");
    expect(numeroDeDestino("11.9999.8888")).toBe("1199998888");
  });

  it("recusa qualquer outro caractere, e o tamanho fora do E.164", () => {
    for (const bruto of [
      "5511999998888@outro-endpoint",
      "5511999998888/sip:destino@host.invalid",
      "551199999888#",
      "55119999;8888",
      "++5511999998888",
      "55+11999998888",
      "1234567",
      "1234567890123456",
      "",
    ]) {
      expect(numeroDeDestino(bruto), bruto).toBeNull();
    }
  });
});

describe("createCallSchema", () => {
  it("devolve o número normalizado", () => {
    const r = createCallSchema.safeParse({ toNumber: "+55 11 99999-8888" });
    expect(r.success && r.data.toNumber).toBe("+5511999998888");
  });

  it("recusa número com caractere que mexe na string de discagem", () => {
    expect(createCallSchema.safeParse({ toNumber: "5511999998888@org-x-trunk-endpoint" }).success).toBe(false);
    expect(createCallSchema.safeParse({ toNumber: "5511999998888/sip:x@y.invalid" }).success).toBe(false);
  });
});

describe("tronco derivado", () => {
  it("o endpoint é sempre o da organização", () => {
    expect(nomeDoEndpoint(ORG)).toBe(`org-${ORG}-trunk-endpoint`);
    expect(troncoDaOrganizacao(ORG)).toBe(`PJSIP/org-${ORG}-trunk-endpoint`);
  });
});

/** O canal é UUID, como todo caminho grava (migration 9961). */
const CANAL = "4b0d1f0e-3333-4c4c-8888-000000000001";

describe("originateCall confere de novo antes do ARI", () => {
  function fetchDublado() {
    const chamadas: Array<{ url: string; corpo: Record<string, unknown> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, corpo: JSON.parse(String(init.body)) as Record<string, unknown> });
        return new Response(JSON.stringify({ id: "canal-1" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    return chamadas;
  }

  it("número válido vira <tech>/<dígitos>@<endpoint>", async () => {
    const chamadas = fetchDublado();
    await originateCall({ toNumber: "+5511999998888", trunkEndpoint: troncoDaOrganizacao(ORG), channelId: CANAL });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.corpo.endpoint).toBe(`PJSIP/5511999998888@org-${ORG}-trunk-endpoint`);
  });

  it("número com @ ou / não chega ao ARI", async () => {
    const chamadas = fetchDublado();
    for (const toNumber of ["5511999998888@org-outra-trunk-endpoint", "5511999998888/sip:x@y.invalid"]) {
      await expect(
        originateCall({ toNumber, trunkEndpoint: troncoDaOrganizacao(ORG), channelId: CANAL }),
      ).rejects.toThrow("numero_de_destino_invalido");
    }
    expect(chamadas).toHaveLength(0);
  });

  it("canal fora do formato de UUID não chega ao ARI (é o AUDIOSOCKET_UUID do dialplan)", async () => {
    const chamadas = fetchDublado();
    for (const channelId of ["c-1", "abc,voice-agent:9092", "1789081888.0", CANAL.toUpperCase()]) {
      await expect(
        originateCall({ toNumber: "5511999998888", trunkEndpoint: troncoDaOrganizacao(ORG), channelId }),
      ).rejects.toThrow("canal_invalido");
    }
    expect(chamadas).toHaveLength(0);
  });

  it("answer, hangup, variável e continue só aceitam UUID nosso ou o id nativo do Asterisk", async () => {
    const chamadas: Array<{ url: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        chamadas.push({ url });
        return new Response(null, { status: 204 });
      }),
    );
    await expect(hangupChannel("../bridges/x")).rejects.toThrow("canal_invalido");
    await expect(answerChannel("x?y")).rejects.toThrow("canal_invalido");
    await expect(continueDialplan("a/b", "from-trunk-audiosocket", "s")).rejects.toThrow("canal_invalido");
    await expect(setChannelVariable("1789081888.0", "AUDIOSOCKET_UUID", "x,voice-agent:1")).rejects.toThrow(
      "canal_invalido",
    );
    expect(chamadas).toHaveLength(0);
    await hangupChannel("1789081888.0");
    await answerChannel(CANAL);
    expect(chamadas.map((c) => c.url)).toEqual([
      expect.stringMatching(/\/ari\/channels\/1789081888\.0\?reason=normal$/),
      expect.stringMatching(new RegExp(`/ari/channels/${CANAL}/answer$`)),
    ]);
  });

  it("tronco com @ ou segunda barra não chega ao ARI", async () => {
    const chamadas = fetchDublado();
    for (const trunkEndpoint of ["PJSIP/a@b", "PJSIP/a/sip:x@y.invalid", "org-1-trunk-endpoint"]) {
      await expect(
        originateCall({ toNumber: "5511999998888", trunkEndpoint, channelId: CANAL }),
      ).rejects.toThrow("tronco_invalido");
    }
    expect(chamadas).toHaveLength(0);
  });
});
