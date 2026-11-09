/**
 * A ligação com IA tem teto de duração (15 minutos por padrão, ajustável na aba
 * Voz do agente) e só abre a sessão paga depois de consultar o teto de gasto da
 * empresa. Dois fios:
 *
 * 1. A ponte (`audioSocketBridge.ts`) pede a despedida um minuto antes e encerra
 *    no teto, fechando a sessão com a OpenAI.
 * 2. `handleAudioSocketConnection` (`index.ts`) consulta `podeGastarComIa` antes
 *    de abrir a ponte; recusado, encerra a ligação sem abrir sessão.
 */
import { EventEmitter } from "node:events";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakes = vi.hoisted(() => ({
  ultimoWs: null as (EventEmitter & { send: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; readyState: number }) | null,
  wsAbertos: 0,
  orcamento: { pode: true, porque: "modo_desligado" } as Record<string, unknown>,
  consultas: [] as Array<[string, string]>,
}));

// WebSocket de brinquedo: nenhum byte sai para a OpenAI.
vi.mock("ws", async () => {
  const { EventEmitter: Emissor } = await import("node:events");
  class FakeWs extends Emissor {
    static OPEN = 1;
    readyState = 1;
    send = vi.fn();
    close = vi.fn();
    constructor() {
      super();
      fakes.wsAbertos += 1;
      fakes.ultimoWs = this as never;
    }
  }
  return { default: FakeWs };
});

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      const linha =
        tabela === "voice_calls"
          ? { id: "ligacao-1", organization_id: "org-1", metadata: null, lead_id: null, contact_id: null }
          : { status: "active" };
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        update: () => chain,
        insert: () => chain,
        single: async () => ({ data: linha, error: null }),
        maybeSingle: async () => ({ data: linha, error: null }),
        then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok),
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/voip/ariClient", () => ({
  connectAriEvents: () => undefined,
  hangupChannel: vi.fn(),
  setChannelVariable: vi.fn(),
  continueDialplan: vi.fn(),
}));
vi.mock("@/lib/ai/agents", () => ({
  getActiveVoiceAgent: async () => ({
    id: "agente-voz",
    systemPrompt: "",
    voice: "marin",
    voiceSpeed: 1,
    voiceModel: "gpt-realtime",
    ragTopK: 5,
    ragSimilarityThreshold: 0.4,
    duracaoMaximaMs: 15 * 60_000,
  }),
}));
vi.mock("@/lib/ai/knowledge/busca", () => ({
  buscarConhecimento: async () => ({ trechos: [] }),
  resolverAcervoDoAgente: async () => [],
}));
vi.mock("@/lib/organizacao/operante", () => ({ ehOperante: () => true }));
vi.mock("@/lib/ai/budget/pode-gastar", () => ({
  podeGastarComIa: async (org: string, purpose: string) => {
    fakes.consultas.push([org, purpose]);
    return fakes.orcamento;
  },
}));

import { AudioSocketCallBridge, DURACAO_MAXIMA_PADRAO_MS } from "./audioSocketBridge";
import { handleAudioSocketConnection } from "./index";

function socketDeBrinquedo() {
  const s = new EventEmitter() as EventEmitter & Record<string, unknown>;
  s.setNoDelay = vi.fn();
  s.write = vi.fn();
  s.end = vi.fn();
  s.destroyed = false;
  return s;
}

function abrirPonte(duracaoMaximaMs?: number) {
  const encerrou = vi.fn();
  const ponte = new AudioSocketCallBridge(socketDeBrinquedo() as never, {
    callId: "call1",
    organizationId: "org1",
    agentInstructions: "",
    voice: "marin",
    voiceSpeed: 1,
    voiceModel: "gpt-realtime",
    onTranscriptTurn: () => {},
    onCallEnded: encerrou,
    knowledgeSourceIdsPromise: Promise.resolve([]),
    searchKnowledge: async () => ({ trechos: [] }),
    ...(duracaoMaximaMs !== undefined ? { duracaoMaximaMs } : {}),
  });
  return { ponte, encerrou, ws: fakes.ultimoWs! };
}

describe("ponte de voz: teto de duração", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sem teto configurado, vale o padrão de 15 minutos: aviso um minuto antes e encerramento no teto", () => {
    expect(DURACAO_MAXIMA_PADRAO_MS).toBe(15 * 60_000);
    const { ponte, encerrou, ws } = abrirPonte();

    vi.advanceTimersByTime(14 * 60_000 - 1);
    expect(encerrou).not.toHaveBeenCalled();
    const enviadosAntes = ws.send.mock.calls.length;

    vi.advanceTimersByTime(1);
    const novos = ws.send.mock.calls.slice(enviadosAntes).map((c) => String(c[0]));
    expect(novos.some((m) => m.includes("tempo máximo") && m.includes("encerrar_chamada"))).toBe(true);
    expect(encerrou).not.toHaveBeenCalled();

    vi.advanceTimersByTime(60_000);
    expect(encerrou).toHaveBeenCalledTimes(1);
    expect(ws.close).toHaveBeenCalled();
    ponte.close();
  });

  it("o teto da aba Voz substitui o padrão", () => {
    const { ponte, encerrou } = abrirPonte(3 * 60_000);
    vi.advanceTimersByTime(3 * 60_000);
    expect(encerrou).toHaveBeenCalledTimes(1);
    ponte.close();
  });

  it("ligação encerrada antes do teto não dispara nada depois", () => {
    const { ponte, encerrou } = abrirPonte(2 * 60_000);
    ponte.close();
    vi.advanceTimersByTime(5 * 60_000);
    expect(encerrou).not.toHaveBeenCalled();
  });
});

describe("ligação de voz consulta o teto de gasto antes de abrir a sessão", () => {
  beforeEach(() => {
    fakes.wsAbertos = 0;
    fakes.consultas = [];
  });

  it("teto atingido com a empresa em parar a IA: encerra a ligação e não abre sessão paga", async () => {
    fakes.orcamento = { pode: false, porque: "teto_atingido", gastoCents: 5000, tetoCents: 5000 };
    const socket = socketDeBrinquedo();
    await handleAudioSocketConnection(socket as never, "canal-1", Buffer.alloc(0));
    expect(fakes.consultas).toEqual([["org-1", "voz_ao_vivo"]]);
    expect(socket.end).toHaveBeenCalled();
    expect(fakes.wsAbertos).toBe(0);
  });

  it("CONTROLE: com orçamento livre, a sessão abre", async () => {
    fakes.orcamento = { pode: true, porque: "modo_desligado" };
    const socket = socketDeBrinquedo();
    await handleAudioSocketConnection(socket as never, "canal-2", Buffer.alloc(0));
    expect(fakes.consultas).toEqual([["org-1", "voz_ao_vivo"]]);
    expect(fakes.wsAbertos).toBe(1);
    socket.emit("close");
  });
});
