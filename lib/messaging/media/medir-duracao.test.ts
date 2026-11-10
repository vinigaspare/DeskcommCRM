import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { custoEstimadoDaTranscricaoCents } from "./custo-da-transcricao";
import { duracaoDoAudioEmSegundos } from "./duracao-do-audio";
import { lerTempoDoFfmpeg, medirDuracaoDecodificando } from "./medir-duracao";

function temFfmpeg(): boolean {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** A nota de voz real de 8 s com o fim reescrito para declarar `segundos`. */
function notaQueDeclara(segundos: number): Buffer {
  const b = Buffer.from(readFileSync("tests/fixtures/midia/audio-curto.ogg"));
  const ultima = b.lastIndexOf(Buffer.from("OggS", "latin1"));
  const preSkip = b.readUInt16LE(b.indexOf(Buffer.from("OpusHead", "latin1")) + 10);
  b.writeBigInt64LE(BigInt(segundos * 48_000 + preSkip), ultima + 6);
  return b;
}

describe("lerTempoDoFfmpeg", () => {
  it("lê o ÚLTIMO time= do stderr", () => {
    const stderr = "size=N/A time=00:00:01.50 bitrate=N/A\rsize=N/A time=00:12:30.04 bitrate=N/A\n";
    expect(lerTempoDoFfmpeg(stderr)).toBeCloseTo(750.04, 2);
  });

  it("sem time= não há duração", () => {
    expect(lerTempoDoFfmpeg("Invalid data found when processing input")).toBeNull();
  });
});

describe("medirDuracaoDecodificando", () => {
  it("devolve a duração que o ffmpeg decodificou", async () => {
    const segundos = await medirDuracaoDecodificando(Buffer.from("x"), {
      rodar: async () => "time=00:06:00.00 bitrate=N/A",
    });
    expect(segundos).toBe(360);
  });

  it("ffmpeg que falha, não existe ou estoura o prazo: não deu para medir (null)", async () => {
    const segundos = await medirDuracaoDecodificando(Buffer.from("x"), {
      rodar: async () => {
        throw new Error("ffmpeg_prazo_estourado");
      },
    });
    expect(segundos).toBeNull();
  });

  it("passa só formatos de áudio, lidos só do arquivo local, e mapeia a faixa de áudio", async () => {
    let argumentos: string[] = [];
    await medirDuracaoDecodificando(Buffer.from("x"), {
      rodar: async (args) => {
        argumentos = args;
        return "";
      },
    });
    expect(argumentos.slice(0, 2)).toEqual(["-protocol_whitelist", "file"]);
    expect(argumentos).toContain("-format_whitelist");
    expect(argumentos.slice(-4)).toEqual(["0:a:0", "-f", "null", "-"]);
  });

  it.skipIf(!temFfmpeg())("com ffmpeg de verdade: o cabeçalho que declara 2 s não engana a medição", async () => {
    const mentirosa = notaQueDeclara(2);
    expect(duracaoDoAudioEmSegundos(mentirosa)).toBeCloseTo(2, 0);
    const medida = await medirDuracaoDecodificando(mentirosa);
    expect(medida).not.toBeNull();
    expect(medida!).toBeGreaterThan(6);
  });
});

describe("custoEstimadoDaTranscricaoCents", () => {
  it("duração vezes o preço por minuto do modelo", () => {
    expect(custoEstimadoDaTranscricaoCents("whisper-1", 60)).toBe(0.6);
    expect(custoEstimadoDaTranscricaoCents("openai/gpt-4o-mini-transcribe", 120)).toBe(0.6);
  });

  it("modelo desconhecido usa o preço mais alto da tabela, nunca zero", () => {
    expect(custoEstimadoDaTranscricaoCents("modelo-qualquer", 60)).toBe(0.6);
  });

  it("sem duração não há estimativa", () => {
    expect(custoEstimadoDaTranscricaoCents("whisper-1", null)).toBeNull();
  });
});
