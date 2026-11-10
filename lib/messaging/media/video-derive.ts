/**
 * Derivação de VÍDEO (Onda 3.1). ffmpeg extrai a faixa de áudio (→ transcrição)
 * e N frames (→ descrição por visão); o derivado combina os dois em texto que
 * qualquer modelo lê (camada universal). Atrás da flag por-agente
 * `video_frames_enabled` (custo: 1 transcrição + N chamadas de visão por vídeo).
 *
 * ffmpeg roda via child_process num diretório temporário isolado (limpo sempre,
 * inclusive em erro). As chamadas de ffmpeg são injetáveis (`runFfmpeg`) p/ teste.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TranscriptionProvider } from "@/lib/messaging/media/transcription";

/** Nº de frames amostrados do vídeo (distribuídos ao longo da duração). */
const FRAME_COUNT = 4;
/** Teto de segurança p/ o vídeo processado (evita ffmpeg travar em arquivo gigante). */
const FRAME_SCALE = "512:-1";

/**
 * Só os contêineres de vídeo que chegam pelos canais, lidos só do arquivo local:
 * o ffmpeg não adivinha o formato de entrada. Vai ANTES do `-i`, nas duas
 * chamadas. Formato fora da lista falha, e a derivação segue sem aquela trilha,
 * como já faz com vídeo sem áudio.
 */
export const ENTRADA_DE_VIDEO = [
  "-protocol_whitelist", "file",
  "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm",
] as const;

export interface VideoDeriveDeps {
  transcriber: TranscriptionProvider;
  describeImage(buffer: Buffer, mime: string): Promise<string>;
  /** Executa ffmpeg com os args dados no cwd; rejeita em exit != 0. Injetável p/ teste. */
  runFfmpeg?: (args: string[], cwd: string) => Promise<void>;
}

/**
 * Prazo de cada chamada de ffmpeg. A derivação roda dentro do dreno do
 * `event_log`, que anda em série: um vídeo que não termina seguraria os eventos
 * de todas as empresas atrás dele. Estourado, o processo morre (SIGKILL) e a
 * trilha falha como falharia um vídeo sem áudio.
 */
export const PRAZO_DO_FFMPEG_MS = 120_000;
/** Quanto do stderr do ffmpeg fica em memória: só o fim, onde vem o erro. */
export const TETO_DO_STDERR = 500;

type Spawn = (cmd: string, args: string[], opts: { cwd: string }) => ReturnType<typeof spawn>;

/** ffmpeg com prazo e stderr cortado. `spawnFn` e `prazoMs` são injetáveis para teste. */
export function rodarFfmpegComPrazo(
  args: string[],
  cwd: string,
  opcoes: { spawnFn?: Spawn; prazoMs?: number } = {},
): Promise<void> {
  const spawnFn = opcoes.spawnFn ?? (spawn as Spawn);
  const prazoMs = opcoes.prazoMs ?? PRAZO_DO_FFMPEG_MS;
  return new Promise((resolve, reject) => {
    const proc = spawnFn("ffmpeg", ["-nostdin", "-y", ...args], { cwd });
    let stderr = "";
    let encerrado = false;
    const prazo = setTimeout(() => {
      if (encerrado) return;
      encerrado = true;
      proc.kill("SIGKILL");
      reject(new Error(`ffmpeg_prazo_estourado: ${prazoMs}ms`));
    }, prazoMs);
    proc.stderr?.on("data", (d) => {
      stderr = (stderr + String(d)).slice(-TETO_DO_STDERR);
    });
    proc.on("error", (err) => {
      if (encerrado) return;
      encerrado = true;
      clearTimeout(prazo);
      reject(new Error(`ffmpeg_spawn_failed: ${err.message}`));
    });
    proc.on("close", (code) => {
      if (encerrado) return;
      encerrado = true;
      clearTimeout(prazo);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg_exit_${code}: ${stderr}`));
    });
  });
}

function defaultRunFfmpeg(args: string[], cwd: string): Promise<void> {
  return rodarFfmpegComPrazo(args, cwd);
}

/**
 * Deriva texto de um vídeo: transcrição do áudio + descrições de frames.
 * Best-effort por trilha: se o vídeo não tem áudio, a transcrição é vazia e
 * seguimos só com os frames (e vice-versa). Sempre limpa os arquivos temporários.
 */
export async function deriveVideoText(buffer: Buffer, deps: VideoDeriveDeps): Promise<string> {
  const run = deps.runFfmpeg ?? defaultRunFfmpeg;
  const dir = await mkdtemp(join(tmpdir(), "vid-derive-"));
  try {
    await writeFile(join(dir, "in.mp4"), buffer);

    // 1) faixa de áudio → ogg/opus mono 16k (ideal p/ Whisper). Pode falhar se sem áudio.
    let transcript = "";
    try {
      await run([...ENTRADA_DE_VIDEO, "-i", "in.mp4", "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libopus", "audio.ogg"], dir);
      const audio = await readFile(join(dir, "audio.ogg"));
      if (audio.byteLength > 0) transcript = await deps.transcriber.transcribe(audio, "audio/ogg");
    } catch {
      transcript = "";
    }

    // 2) N frames distribuídos ao longo do vídeo → jpg.
    let frameDescriptions: string[] = [];
    try {
      await run(
        [...ENTRADA_DE_VIDEO, "-i", "in.mp4", "-vf", `thumbnail,scale=${FRAME_SCALE}`, "-frames:v", String(FRAME_COUNT), "frame-%02d.jpg"],
        dir,
      );
      const files = (await readdir(dir)).filter((f) => f.startsWith("frame-")).sort();
      const described = await Promise.all(
        files.map(async (f) => {
          const bytes = await readFile(join(dir, f));
          try {
            return await deps.describeImage(bytes, "image/jpeg");
          } catch {
            return "";
          }
        }),
      );
      frameDescriptions = described.filter((d) => d.trim() !== "");
    } catch {
      frameDescriptions = [];
    }

    const parts: string[] = [];
    if (transcript.trim() !== "") parts.push(`Transcrição do áudio do vídeo: ${transcript.trim()}`);
    if (frameDescriptions.length > 0)
      parts.push(`Cenas do vídeo:\n${frameDescriptions.map((d, i) => `- Quadro ${i + 1}: ${d.trim()}`).join("\n")}`);
    return parts.join("\n\n");
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
