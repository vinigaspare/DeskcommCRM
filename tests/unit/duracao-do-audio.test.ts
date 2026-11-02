/**
 * Duração do áudio pelo cabeçalho do Ogg (Bloco 6, passo 6.1).
 *
 * As fixtures são áudios de verdade gerados com ffmpeg: `audio-curto.ogg` é
 * uma nota de voz Opus de 8,3 s (o ffprobe mede 8,31; o cabeçalho, 8,30) e `audio-vorbis.ogg`
 * um Vorbis de 7 s. O áudio longo é o curto com o `granule` da última página
 * reescrito — um arquivo de 6 minutos não cabe no repositório.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  LIMITE_DO_AUDIO_PARA_IA_SEGUNDOS,
  audioLongoDemaisParaIA,
  duracaoDoAudioEmSegundos,
  duracaoLegivel,
} from "@/lib/messaging/media/duracao-do-audio";

const curto = readFileSync("tests/fixtures/midia/audio-curto.ogg");
const vorbis = readFileSync("tests/fixtures/midia/audio-vorbis.ogg");

/** Reescreve o granule da última página: o mesmo arquivo, outra duração. */
function comDuracao(buffer: Buffer, segundos: number): Buffer {
  const copia = Buffer.from(buffer);
  const ultima = copia.lastIndexOf(Buffer.from("OggS", "latin1"));
  const preSkip = copia.readUInt16LE(copia.indexOf(Buffer.from("OpusHead", "latin1")) + 10);
  copia.writeBigInt64LE(BigInt(Math.round(segundos * 48_000) + preSkip), ultima + 6);
  return copia;
}

describe("duracaoDoAudioEmSegundos", () => {
  it("mede a nota de voz Opus como o ffprobe", () => {
    expect(duracaoDoAudioEmSegundos(curto)).toBeCloseTo(8.3, 1);
  });

  it("mede Vorbis pela taxa do cabeçalho", () => {
    expect(duracaoDoAudioEmSegundos(vorbis)).toBeCloseTo(7.0, 1);
  });

  it("formato que não conhece devolve null, nunca chuta", () => {
    expect(duracaoDoAudioEmSegundos(Buffer.from("ID3\x04 isto seria um mp3", "latin1"))).toBeNull();
    expect(duracaoDoAudioEmSegundos(Buffer.alloc(0))).toBeNull();
  });

  it("enxerga o áudio de 6 minutos", () => {
    expect(duracaoDoAudioEmSegundos(comDuracao(curto, 370))).toBeCloseTo(370, 0);
  });
});

describe("audioLongoDemaisParaIA", () => {
  it("o teto é de 5 minutos", () => {
    expect(LIMITE_DO_AUDIO_PARA_IA_SEGUNDOS).toBe(300);
  });

  it("passa do teto: atendente; até o teto ou desconhecido: IA", () => {
    expect(audioLongoDemaisParaIA(duracaoDoAudioEmSegundos(comDuracao(curto, 370)))).toBe(true);
    expect(audioLongoDemaisParaIA(duracaoDoAudioEmSegundos(comDuracao(curto, 300)))).toBe(false);
    expect(audioLongoDemaisParaIA(duracaoDoAudioEmSegundos(curto))).toBe(false);
    expect(audioLongoDemaisParaIA(null)).toBe(false);
  });
});

describe("duracaoLegivel", () => {
  it("escreve como gente", () => {
    expect(duracaoLegivel(8.3)).toBe("8 s");
    expect(duracaoLegivel(370)).toBe("6 min 10 s");
    expect(duracaoLegivel(600)).toBe("10 min");
  });
});
