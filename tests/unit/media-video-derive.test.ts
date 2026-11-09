import { afterEach, describe, expect, it, vi } from "vitest";

import { EventEmitter } from "node:events";

import {
  ENTRADA_DE_VIDEO,
  TETO_DO_STDERR,
  deriveVideoText,
  rodarFfmpegComPrazo,
} from "@/lib/messaging/media/video-derive";

// Evita tocar o filesystem real / ffmpeg: mocka fs/promises usado pelo módulo.
// vi.hoisted p/ o factory (hoisted) alcançar as refs.
const { files, fsMock } = vi.hoisted(() => {
  const files: Record<string, Buffer> = {};
  const fsMock = {
    mkdtemp: vi.fn(async () => "/tmp/vid-derive-test"),
    writeFile: vi.fn(async () => undefined),
    readFile: vi.fn(async (p: string) => files[p.split("/").pop()!] ?? Buffer.from([0])),
    readdir: vi.fn(async () => Object.keys(files).filter((f) => f.startsWith("frame-"))),
    rm: vi.fn(async () => undefined),
  };
  return { files, fsMock };
});
vi.mock("node:fs/promises", () => ({ ...fsMock, default: fsMock }));

function deps(over: Partial<Parameters<typeof deriveVideoText>[1]> = {}) {
  return {
    transcriber: { transcribe: vi.fn(async () => "olá quero comprar o produto") },
    describeImage: vi.fn(async () => "pessoa segurando um tênis vermelho"),
    // runFfmpeg fake: "cria" audio.ogg + 2 frames no mapa de arquivos.
    runFfmpeg: vi.fn(async (args: string[]) => {
      if (args.includes("audio.ogg")) files["audio.ogg"] = Buffer.from([1, 2, 3]);
      else {
        files["frame-01.jpg"] = Buffer.from([1]);
        files["frame-02.jpg"] = Buffer.from([2]);
      }
    }),
    ...over,
  };
}

afterEach(() => {
  for (const k of Object.keys(files)) delete files[k];
});

describe("deriveVideoText", () => {
  it("as duas chamadas do ffmpeg passam a lista de formatos inteira antes do -i", async () => {
    const runFfmpeg = vi.fn(async (_args: string[], _cwd: string) => undefined);
    await deriveVideoText(Buffer.from([9]), deps({ runFfmpeg }));
    expect(runFfmpeg).toHaveBeenCalledTimes(2);
    for (const [args] of runFfmpeg.mock.calls) {
      const antes = args.slice(0, args.indexOf("-i"));
      expect(args.indexOf("-i")).toBeGreaterThan(0);
      for (let k = 0; k < ENTRADA_DE_VIDEO.length; k += 2) {
        const flag = ENTRADA_DE_VIDEO[k]!;
        expect(antes, `${flag} antes do -i`).toContain(flag);
        expect(antes[antes.indexOf(flag) + 1]).toBe(ENTRADA_DE_VIDEO[k + 1]);
      }
    }
  });

  it("combina transcrição do áudio + descrição dos frames", async () => {
    const out = await deriveVideoText(Buffer.from([9]), deps());
    expect(out).toContain("Transcrição do áudio do vídeo: olá quero comprar o produto");
    expect(out).toContain("Cenas do vídeo:");
    expect(out).toContain("Quadro 1: pessoa segurando um tênis vermelho");
  });

  it("vídeo SEM áudio → só as cenas (transcrição vazia não quebra)", async () => {
    const d = deps({
      runFfmpeg: vi.fn(async (args: string[]) => {
        if (args.includes("audio.ogg")) throw new Error("no audio stream");
        files["frame-01.jpg"] = Buffer.from([1]);
      }),
    });
    const out = await deriveVideoText(Buffer.from([9]), d);
    expect(out).not.toContain("Transcrição");
    expect(out).toContain("Cenas do vídeo:");
  });

  it("limpa o diretório temporário mesmo se a visão falhar", async () => {
    const d = deps({ describeImage: vi.fn(async () => { throw new Error("vision down"); }) });
    const out = await deriveVideoText(Buffer.from([9]), d);
    // frames falharam → só transcrição sobra; e o rm foi chamado (cleanup).
    expect(out).toContain("Transcrição do áudio");
    expect(fsMock.rm).toHaveBeenCalled();
  });
});

/**
 * O ffmpeg da derivação roda dentro do dreno do event_log, que anda em série.
 * Um vídeo que não termina não pode segurar a fila: estourado o prazo, o
 * processo morre e a chamada falha. O stderr guardado tem teto.
 */
describe("rodarFfmpegComPrazo", () => {
  function processoFalso() {
    const proc = new EventEmitter() as EventEmitter & { stderr: EventEmitter; kill: ReturnType<typeof vi.fn> };
    proc.stderr = new EventEmitter();
    proc.kill = vi.fn();
    return proc;
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("mata o processo que passa do prazo e falha a chamada", async () => {
    vi.useFakeTimers();
    const proc = processoFalso();
    const chamada = rodarFfmpegComPrazo(["-i", "in.mp4", "audio.ogg"], "/tmp/x", {
      spawnFn: (() => proc) as never,
      prazoMs: 1_000,
    });
    const resultado = chamada.then(
      () => "resolveu",
      (e: Error) => e.message,
    );
    await vi.advanceTimersByTimeAsync(1_001);
    expect(proc.kill).toHaveBeenCalledWith("SIGKILL");
    expect(await resultado).toMatch(/^ffmpeg_prazo_estourado/);
  });

  it("guarda só o fim do stderr, por mais que o ffmpeg escreva", async () => {
    const proc = processoFalso();
    const chamada = rodarFfmpegComPrazo(["-i", "in.mp4"], "/tmp/x", { spawnFn: (() => proc) as never, prazoMs: 60_000 });
    for (let i = 0; i < 1000; i++) proc.stderr.emit("data", Buffer.from("x".repeat(1000)));
    proc.stderr.emit("data", Buffer.from("FIM-DO-ERRO"));
    proc.emit("close", 1);
    const erro = await chamada.then(() => null, (e: Error) => e.message);
    expect(erro).toContain("FIM-DO-ERRO");
    expect(erro!.length).toBeLessThanOrEqual(TETO_DO_STDERR + 20);
  });

  it("CONTROLE: o ffmpeg que termina a tempo resolve e não é morto", async () => {
    vi.useFakeTimers();
    const proc = processoFalso();
    const chamada = rodarFfmpegComPrazo(["-i", "in.mp4"], "/tmp/x", { spawnFn: (() => proc) as never, prazoMs: 1_000 });
    proc.emit("close", 0);
    await expect(chamada).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(proc.kill).not.toHaveBeenCalled();
  });
});
