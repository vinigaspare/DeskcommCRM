/**
 * Quanto dura um áudio DE VERDADE: medido decodificando, não lido do arquivo.
 *
 * ═══ Por que existe ═══
 *
 * A guarda de 5 minutos (`duracao-do-audio.ts`) lia a duração que o próprio
 * arquivo declara: num Ogg, a posição da última página, escrita por quem gerou o
 * arquivo; nos outros formatos, nada (duração desconhecida passava). A
 * transcrição é paga por minuto, então a duração que decide se o áudio vai para
 * o serviço pago tem de ser medida por nós.
 *
 * ═══ Como mede ═══
 *
 * O ffmpeg decodifica a faixa de áudio inteira para o nada (`-f null`) e o
 * último `time=` que ele escreve é a duração decodificada. Decodificar voz é
 * dezenas de vezes mais rápido que o tempo real. Com prazo (o processo é morto
 * ao estourar) e teto no que se guarda do stderr. Qualquer falha devolve `null`:
 * quem chama decide o que fazer com "não deu para medir" (a guarda recusa).
 *
 * Só os formatos de áudio que chegam pelos canais, lidos só do arquivo local,
 * como na derivação de vídeo.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Prazo padrão da medição. Áudio que o ffmpeg não decodifica nisso não é medido. */
export const PRAZO_DA_MEDICAO_MS = 30_000;

/** Quanto do stderr se guarda (o fim é o que interessa: o último `time=`). */
const TETO_DO_STDERR = 16 * 1024;

export const ENTRADA_DE_AUDIO = [
  "-protocol_whitelist", "file",
  "-format_whitelist", "ogg,mp3,wav,aac,amr,flac,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm",
] as const;

/** O último `time=HH:MM:SS.cc` do stderr do ffmpeg, em segundos. `null` se não houver. */
export function lerTempoDoFfmpeg(stderr: string): number | null {
  const achados = [...stderr.matchAll(/time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g)];
  const ultimo = achados.at(-1);
  if (!ultimo) return null;
  const segundos = Number(ultimo[1]) * 3600 + Number(ultimo[2]) * 60 + Number(ultimo[3]);
  return Number.isFinite(segundos) ? segundos : null;
}

/** Roda o ffmpeg e devolve o fim do stderr; rejeita em saída != 0, erro ou prazo. */
export type RodarFfmpegParaMedir = (args: string[], cwd: string, prazoMs: number) => Promise<string>;

function rodarFfmpeg(args: string[], cwd: string, prazoMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", ["-nostdin", "-hide_banner", ...args], { cwd });
    let stderr = "";
    let terminou = false;
    const prazo = setTimeout(() => {
      if (terminou) return;
      terminou = true;
      proc.kill("SIGKILL");
      reject(new Error("ffmpeg_prazo_estourado"));
    }, prazoMs);
    proc.stderr.on("data", (d) => {
      stderr += String(d);
      if (stderr.length > TETO_DO_STDERR) stderr = stderr.slice(-TETO_DO_STDERR);
    });
    proc.on("error", (err) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(prazo);
      reject(new Error(`ffmpeg_spawn_failed: ${err.message}`));
    });
    proc.on("close", (code) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(prazo);
      if (code === 0) resolve(stderr);
      else reject(new Error(`ffmpeg_exit_${code}`));
    });
  });
}

/** A duração decodificada, em segundos, ou `null` quando não deu para medir. */
export async function medirDuracaoDecodificando(
  buffer: Buffer,
  opcoes: { prazoMs?: number; rodar?: RodarFfmpegParaMedir } = {},
): Promise<number | null> {
  const rodar = opcoes.rodar ?? rodarFfmpeg;
  const prazoMs = opcoes.prazoMs ?? PRAZO_DA_MEDICAO_MS;
  let dir: string | null = null;
  try {
    dir = await mkdtemp(join(tmpdir(), "audio-duracao-"));
    await writeFile(join(dir, "entrada"), buffer);
    const stderr = await rodar(
      [...ENTRADA_DE_AUDIO, "-i", "entrada", "-map", "0:a:0", "-f", "null", "-"],
      dir,
      prazoMs,
    );
    return lerTempoDoFfmpeg(stderr);
  } catch {
    return null;
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
