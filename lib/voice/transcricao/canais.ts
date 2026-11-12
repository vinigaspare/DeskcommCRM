/**
 * Separa a gravação estéreo da ligação em dois arquivos mono, um por lado
 * (`lib/voice/transcricao/turnos.ts`: equipe à esquerda, cliente à direita), no
 * formato que a transcrição aceita. ffmpeg num diretório temporário, limpo
 * sempre, com o mesmo prazo da derivação de vídeo.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { rodarFfmpegComPrazo } from "@/lib/messaging/media/video-derive";

import type { Lado } from "./turnos";

export interface LadosEmMono {
  equipe: Buffer;
  cliente: Buffer;
}

type Rodar = (args: string[], cwd: string) => Promise<void>;

/** Gravação mono (sem canal do cliente) vira o mesmo áudio nos dois lados: só a equipe é transcrita. */
export async function separarLados(gravacao: Buffer, rodar: Rodar = (a, c) => rodarFfmpegComPrazo(a, c)): Promise<LadosEmMono & { canais: number }> {
  const dir = await mkdtemp(join(tmpdir(), "ligacao-"));
  try {
    await writeFile(join(dir, "entrada"), gravacao);
    // mp3 de 16 kHz mono: pequeno, e o que a transcrição aceita sem conversão.
    const saida = (lado: Lado, canal: "c0" | "c1") => ["-af", `pan=mono|c0=${canal}`, "-ar", "16000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k", `${lado}.mp3`];
    let canais = 2;
    try {
      await rodar(["-i", "entrada", ...saida("equipe", "c0"), ...saida("cliente", "c1")], dir);
    } catch {
      // Arquivo mono: não há canal 1. Transcreve o único canal como a ligação inteira.
      canais = 1;
      await rodar(["-i", "entrada", "-ar", "16000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k", "equipe.mp3"], dir);
      return { equipe: await readFile(join(dir, "equipe.mp3")), cliente: Buffer.alloc(0), canais };
    }
    return { equipe: await readFile(join(dir, "equipe.mp3")), cliente: await readFile(join(dir, "cliente.mp3")), canais };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Uma fala de um lado: o trecho entre dois silêncios, em segundos desde o começo. */
export interface Fala {
  inicioS: number;
  fimS: number;
}

/** Fala mais longa que isto é partida: o serviço de transcrição devolve só o texto, sem tempo dentro do trecho. */
export const FALA_MAXIMA_S = 30;
/**
 * Abaixo disto é ruído (um "hum", o clique do microfone), não fala. E é numa
 * fala curta que o Whisper mais inventa ("Thank you." numa caixa postal).
 */
const FALA_MINIMA_S = 1;
/** Pausa menor que isto é respiração no meio da frase: as duas metades viram uma fala. */
const PAUSA_QUE_JUNTA_S = 1.5;

/**
 * As falas entre os silêncios que o `silencedetect` do ffmpeg acha no stderr.
 * Pura, para teste: recebe o stderr e a duração total.
 */
export function falasDoSilencio(stderr: string, duracaoS: number): Fala[] {
  const silencios: Array<{ ini: number; fim: number }> = [];
  let aberto: number | null = null;
  for (const linha of stderr.split("\n")) {
    const ini = /silence_start:\s*(-?[\d.]+)/.exec(linha);
    if (ini) aberto = Math.max(0, Number(ini[1]));
    const fim = /silence_end:\s*([\d.]+)/.exec(linha);
    if (fim) {
      silencios.push({ ini: aberto ?? 0, fim: Number(fim[1]) });
      aberto = null;
    }
  }
  if (aberto !== null) silencios.push({ ini: aberto, fim: duracaoS });

  const brutas: Fala[] = [];
  let cursor = 0;
  for (const s of silencios) {
    if (s.ini > cursor) brutas.push({ inicioS: cursor, fimS: s.ini });
    cursor = Math.max(cursor, s.fim);
  }
  if (duracaoS > cursor) brutas.push({ inicioS: cursor, fimS: duracaoS });

  const juntas: Fala[] = [];
  for (const f of brutas) {
    const ultima = juntas.at(-1);
    if (ultima && f.inicioS - ultima.fimS < PAUSA_QUE_JUNTA_S) ultima.fimS = f.fimS;
    else juntas.push({ ...f });
  }
  const falas = juntas.filter((f) => f.fimS - f.inicioS >= FALA_MINIMA_S);

  return falas.flatMap((f) => {
    const partes: Fala[] = [];
    for (let i = f.inicioS; i < f.fimS; i += FALA_MAXIMA_S) partes.push({ inicioS: i, fimS: Math.min(f.fimS, i + FALA_MAXIMA_S) });
    return partes;
  });
}

/** A duração que o ffmpeg imprime no stderr ("Duration: 00:01:02.35"). */
export function duracaoDoStderr(stderr: string): number | null {
  const m = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(stderr);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

type RodarComStderr = (args: string[], cwd: string) => Promise<string>;

/** ffmpeg devolvendo o stderr inteiro (o `silencedetect` escreve lá), com prazo. */
export function rodarFfmpegLendo(args: string[], cwd: string, prazoMs = 120_000): Promise<string> {
  return new Promise((ok, erro) => {
    const proc = spawn("ffmpeg", ["-nostdin", "-hide_banner", "-y", ...args], { cwd });
    let stderr = "";
    proc.stderr?.on("data", (d: Buffer) => {
      stderr += d.toString();
      if (stderr.length > 2_000_000) stderr = stderr.slice(-1_000_000);
    });
    const prazo = setTimeout(() => {
      proc.kill("SIGKILL");
      erro(new Error(`ffmpeg_prazo_estourado: ${prazoMs}ms`));
    }, prazoMs);
    proc.on("error", (e) => {
      clearTimeout(prazo);
      erro(e);
    });
    proc.on("close", (codigo) => {
      clearTimeout(prazo);
      if (codigo === 0) ok(stderr);
      else erro(new Error(`ffmpeg saiu com ${codigo}: ${stderr.slice(-300)}`));
    });
  });
}

/**
 * Corta um lado (mp3 mono) nas falas e devolve cada uma como um mp3 próprio, com
 * o começo. Lado vazio ou só silêncio devolve lista vazia.
 */
export async function falasDoLado(mono: Buffer, rodar: RodarComStderr = rodarFfmpegLendo): Promise<Array<Fala & { audio: Buffer }>> {
  if (mono.length === 0) return [];
  const dir = await mkdtemp(join(tmpdir(), "falas-"));
  try {
    await writeFile(join(dir, "lado.mp3"), mono);
    const stderr = await rodar(["-i", "lado.mp3", "-af", "silencedetect=noise=-35dB:d=0.7", "-f", "null", "-"], dir);
    const duracao = duracaoDoStderr(stderr);
    if (duracao === null) return [];
    const falas = falasDoSilencio(stderr, duracao);
    const saida: Array<Fala & { audio: Buffer }> = [];
    for (const [i, f] of falas.entries()) {
      await rodar(["-ss", f.inicioS.toFixed(2), "-to", f.fimS.toFixed(2), "-i", "lado.mp3", "-c:a", "libmp3lame", "-b:a", "64k", `f${i}.mp3`], dir);
      saida.push({ ...f, audio: await readFile(join(dir, `f${i}.mp3`)) });
    }
    return saida;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
