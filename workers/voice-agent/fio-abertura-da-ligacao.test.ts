/**
 * O começo da ligação que a IA fez (`audioSocketBridge.ts` + `./abertura.ts`).
 * Na quarta ligação real (11/11/2026) o filtro de chamadas do celular falou
 * por cima do cumprimento e a IA cumprimentou de novo. Agora a sessão não
 * responde sozinha: a ponte lê a primeira fala e decide.
 */
import { EventEmitter } from "node:events";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakes = vi.hoisted(() => ({
  ultimoWs: null as (EventEmitter & { send: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; readyState: number }) | null,
}));

vi.mock("ws", async () => {
  const { EventEmitter: Emissor } = await import("node:events");
  class FakeWs extends Emissor {
    static OPEN = 1;
    readyState = 1;
    send = vi.fn();
    close = vi.fn();
    constructor() {
      super();
      fakes.ultimoWs = this as never;
    }
  }
  return { default: FakeWs };
});

import { AudioSocketCallBridge } from "./audioSocketBridge";

function socketDeBrinquedo() {
  const s = new EventEmitter() as EventEmitter & Record<string, unknown>;
  s.setNoDelay = vi.fn();
  s.write = vi.fn();
  s.end = vi.fn();
  s.destroyed = false;
  return s;
}

async function abrir(comMissao: boolean) {
  const encerrou = vi.fn();
  const ferramentas: Array<[string, string]> = [];
  const socket = socketDeBrinquedo();
  const ponte = new AudioSocketCallBridge(socket as never, {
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
    ...(comMissao
      ? {
          missao: { instrucoes: "", ferramentas: [], abrirFalando: true },
          onFerramentaDaMissao: (nome: string, args: string) => void ferramentas.push([nome, args]),
        }
      : {}),
  });
  const ws = fakes.ultimoWs!;
  ws.emit("open");
  await vi.advanceTimersByTimeAsync(0);
  const evento = (e: Record<string, unknown>) => ws.emit("message", Buffer.from(JSON.stringify(e)));
  const enviados = () => ws.send.mock.calls.map((c) => JSON.parse(String(c[0])) as { type: string; session?: unknown; item?: { content?: Array<{ text: string }> } });
  const pedidosDeResposta = () => enviados().filter((m) => m.type === "response.create").length;
  const instrucoes = () => enviados().flatMap((m) => (m.type === "conversation.item.create" ? (m.item?.content ?? []).map((c) => c.text) : []));
  const quadrosTocados = () => (socket.write as ReturnType<typeof vi.fn>).mock.calls.length;
  return { ponte, encerrou, ferramentas, evento, enviados, pedidosDeResposta, instrucoes, quadrosTocados };
}

const FILTRO = "Se você disser seu nome e o motivo da ligação, eu vou ver se essa pessoa está disponível.";

describe("abertura da ligação que a IA fez", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("a sessão não responde sozinha na ligação da IA, e responde na recebida", async () => {
    const daIa = await abrir(true);
    const recebida = await abrir(false);
    const deteccao = (e: ReturnType<typeof daIa.enviados>) =>
      (e.find((m) => m.type === "session.update")!.session as { audio: { input: { turn_detection: { create_response: boolean } } } }).audio.input.turn_detection;
    expect(deteccao(daIa.enviados()).create_response).toBe(false);
    expect(deteccao(recebida.enviados()).create_response).toBe(true);
    daIa.ponte.close();
    recebida.ponte.close();
  });

  it("o filtro fala por cima do cumprimento: a IA se identifica uma vez, sem cumprimentar de novo, e espera", async () => {
    const t = await abrir(true);
    vi.advanceTimersByTime(3_000);
    expect(t.pedidosDeResposta()).toBe(1); // o cumprimento de quem atende calado
    t.evento({ type: "response.created" });
    t.evento({ type: "input_audio_buffer.speech_started" });
    t.evento({ type: "response.done", response: { output: [] } });
    t.evento({ type: "input_audio_buffer.committed" });
    expect(t.pedidosDeResposta()).toBe(1); // fim de fala no começo não responde sozinho
    t.evento({ type: "conversation.item.input_audio_transcription.completed", transcript: FILTRO });
    expect(t.instrucoes().some((i) => i.includes("sem cumprimentar de novo"))).toBe(true);
    expect(t.pedidosDeResposta()).toBe(2);

    t.evento({ type: "response.created" });
    t.evento({ type: "response.done", response: { output: [] } });
    t.evento({ type: "input_audio_buffer.committed" });
    t.evento({ type: "conversation.item.input_audio_transcription.completed", transcript: "Obrigado, aguarde." });
    expect(t.pedidosDeResposta()).toBe(2); // calada enquanto o filtro chama a pessoa

    t.evento({ type: "input_audio_buffer.committed" });
    t.evento({ type: "conversation.item.input_audio_transcription.completed", transcript: "Alô?" });
    expect(t.pedidosDeResposta()).toBe(3);
    expect(t.instrucoes().some((i) => i.includes("Não repita a saudação"))).toBe(true);

    // Dali em diante, a conversa segue no ritmo da sessão.
    t.evento({ type: "response.created" });
    t.evento({ type: "response.done", response: { output: [] } });
    t.evento({ type: "input_audio_buffer.committed" });
    expect(t.pedidosDeResposta()).toBe(4);
    t.ponte.close();
  });

  it("caixa postal: registra 'outro' e desliga sem recado", async () => {
    const t = await abrir(true);
    t.evento({ type: "input_audio_buffer.speech_started" });
    t.evento({ type: "input_audio_buffer.committed" });
    t.evento({
      type: "conversation.item.input_audio_transcription.completed",
      transcript: "A pessoa para quem você ligou não pode atender agora. Deixe sua mensagem após o sinal.",
    });
    expect(t.ferramentas).toEqual([["registrar_resultado", JSON.stringify({ resultado: "outro", observacao: "caixa postal ou gravação" })]]);
    expect(t.encerrou).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(t.pedidosDeResposta()).toBe(0);
  });

  it("a pessoa diz alô antes da IA: responde à pessoa, sem a instrução de não repetir", async () => {
    const t = await abrir(true);
    t.evento({ type: "input_audio_buffer.speech_started" });
    vi.advanceTimersByTime(3_000);
    expect(t.pedidosDeResposta()).toBe(0); // alguém falando: o cumprimento espera
    t.evento({ type: "input_audio_buffer.committed" });
    t.evento({ type: "conversation.item.input_audio_transcription.completed", transcript: "Alô?" });
    expect(t.pedidosDeResposta()).toBe(1);
    expect(t.instrucoes()).toEqual([]);
    t.ponte.close();
  });

  it("depois de a IA pedir para encerrar, a fala da pessoa não pede outra resposta", async () => {
    const t = await abrir(true);
    t.evento({ type: "input_audio_buffer.committed" });
    t.evento({ type: "conversation.item.input_audio_transcription.completed", transcript: "Alô?" });
    expect(t.pedidosDeResposta()).toBe(1);
    t.evento({ type: "response.created" });
    t.evento({ type: "response.done", response: { output: [{ type: "function_call", name: "encerrar_chamada" }] } });
    t.evento({ type: "input_audio_buffer.speech_started" });
    t.evento({ type: "input_audio_buffer.committed" });
    expect(t.pedidosDeResposta()).toBe(1);
    t.ponte.close();
  });

  it("a pessoa volta a falar: o resto da resposta cortada não toca e a resposta é cancelada", async () => {
    const t = await abrir(true);
    t.evento({ type: "input_audio_buffer.committed" });
    t.evento({ type: "conversation.item.input_audio_transcription.completed", transcript: "Alô?" });
    t.evento({ type: "response.created", response: { id: "resp_1" } });
    t.evento({ type: "input_audio_buffer.speech_started" });
    expect(t.enviados().some((m) => m.type === "response.cancel")).toBe(true);
    // O áudio que ainda chega da resposta cortada é descartado.
    t.evento({ type: "response.output_audio.delta", response_id: "resp_1", delta: Buffer.alloc(800, 0x7f).toString("base64") });
    vi.advanceTimersByTime(200);
    expect(t.quadrosTocados()).toBe(0);
    // CONTROLE: o da resposta seguinte toca.
    t.evento({ type: "response.done", response: { id: "resp_1", output: [] } });
    t.evento({ type: "response.created", response: { id: "resp_2" } });
    t.evento({ type: "response.output_audio.delta", response_id: "resp_2", delta: Buffer.alloc(800, 0x7f).toString("base64") });
    vi.advanceTimersByTime(200);
    expect(t.quadrosTocados()).toBeGreaterThan(0);
    t.ponte.close();
  });

  it("a transcrição não chega: segue como pessoa depois da espera", async () => {
    const t = await abrir(true);
    t.evento({ type: "input_audio_buffer.speech_started" });
    t.evento({ type: "input_audio_buffer.committed" });
    vi.advanceTimersByTime(3_999);
    expect(t.pedidosDeResposta()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(t.pedidosDeResposta()).toBe(1);
    t.ponte.close();
  });
});
