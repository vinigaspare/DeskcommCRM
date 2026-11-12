/**
 * A transcrição da ligação da equipe: o áudio da API4COM é copiado para a pasta
 * da empresa antes de transcrever, a gravação que ainda não ficou pronta espera
 * sem contar falha, sem quem transcreva fica dito por quê, o texto sai com os
 * dois lados intercalados, e a rodada só pega empresa que ligou a gravação.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/organizacao/operante", () => ({ idsDeOrgsParadas: async () => ["org-parada"] }));
vi.mock("./transcritor", () => ({ montarTranscritorDaLigacao: async () => ({ ok: false, motivo: "não usado", barradoPeloTeto: false }) }));

import { precisaTranscrever, rodarTranscricaoDasLigacoes, transcreverLigacao, type DepsDaTranscricao, type LigacaoParaTranscrever } from "./transcrever";

type Linha = Record<string, unknown>;
const pega = (l: Linha, caminho: string) => caminho.split("->").reduce<unknown>((v, k) => (v as Linha | null | undefined)?.[k.replace(/^>/, "")], l);

function bancoFalso(tabelas: Record<string, Linha[]>) {
  const from = (tabela: string) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let patch: Linha | null = null;
    let limite = Infinity;
    const executar = () => {
      const alvo = (tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l))).slice(0, limite);
      if (patch) for (const l of alvo) Object.assign(l, JSON.parse(JSON.stringify(patch)));
      return alvo;
    };
    const q = {
      select: () => q,
      update: (p: Linha) => ((patch = p), q),
      eq: (c: string, v: unknown) => (filtros.push((l) => String(pega(l, c)) === String(v)), q),
      in: (c: string, vs: unknown[]) => (filtros.push((l) => vs.includes(l[c])), q),
      not: (c: string) => (filtros.push((l) => l[c] != null), q),
      gte: (c: string, v: string) => (filtros.push((l) => String(l[c]) >= v), q),
      order: () => q,
      limit: (n: number) => ((limite = n), q),
      then: (ok: (r: unknown) => void) => ok({ data: executar(), error: null }),
    };
    return q;
  };
  return { from } as never;
}

const ORG = "11111111-1111-4111-8111-111111111111";
const AGORA = new Date("2026-11-12T16:00:00Z");

const ligacao = (extra: Partial<LigacaoParaTranscrever> = {}): LigacaoParaTranscrever => ({
  id: "lig-1",
  organization_id: ORG,
  provider: "sip",
  handled_by: "human",
  started_at: "2026-11-12T15:00:00Z",
  answered_at: "2026-11-12T15:00:05Z",
  ended_at: "2026-11-12T15:01:00Z",
  metadata: { api4com: { gravacao: "https://listener.api4com.com/files/listen/a.mp3" } },
  ...extra,
});

let subidos: Array<{ caminho: string; bytes: number }>;
let ouvidos: string[];

function deps(extra: Partial<DepsDaTranscricao> = {}): DepsDaTranscricao {
  return {
    agora: () => AGORA,
    montarTranscritor: async () => ({
      ok: true,
      transcritor: {
        transcrever: async (audio) => {
          ouvidos.push(audio.toString());
          return { "fala-e1": "Oi, aqui é a Ana.", "fala-c1": "Oi, tudo bem.", "fala-e2": "Posso marcar?" }[audio.toString()] ?? "";
        },
        provider: "openai",
        modelo: "whisper-1",
        origem: "openai_da_organizacao" as never,
        registrarCusto: async () => undefined,
      },
    }),
    baixar: async () => Buffer.from("estereo"),
    subir: async (caminho, audio) => void subidos.push({ caminho, bytes: audio.length }),
    gravacaoDaApi4com: async () => ({ status: 200, audio: Buffer.from("mp3-da-api4com"), tipo: "audio/mpeg" }),
    separar: async () => ({ equipe: Buffer.from("e"), cliente: Buffer.from("c"), canais: 2 }),
    falas: async (mono) =>
      mono.toString() === "e"
        ? [
            { inicioS: 0.5, fimS: 2, audio: Buffer.from("fala-e1") },
            { inicioS: 6, fimS: 7, audio: Buffer.from("fala-e2") },
          ]
        : [{ inicioS: 3, fimS: 4.5, audio: Buffer.from("fala-c1") }],
    ...extra,
  };
}

beforeEach(() => {
  subidos = [];
  ouvidos = [];
});

describe("transcrever a ligação da equipe", () => {
  it("copia a gravação da API4COM para a pasta da empresa e grava os lados intercalados", async () => {
    const l = ligacao();
    const tabelas: Record<string, Linha[]> = { voice_calls: [{ ...l }] };
    expect(await transcreverLigacao(bancoFalso(tabelas), l, deps())).toBe("pronta");
    expect(subidos).toEqual([{ caminho: `${ORG}/ligacoes/lig-1.mp3`, bytes: 14 }]);
    const linha = tabelas.voice_calls![0]!;
    expect(linha.transcript).toEqual([
      { speaker: "equipe", text: "Oi, aqui é a Ana.", ts: "2026-11-12T15:00:05.500Z" },
      { speaker: "cliente", text: "Oi, tudo bem.", ts: "2026-11-12T15:00:08.000Z" },
      { speaker: "equipe", text: "Posso marcar?", ts: "2026-11-12T15:00:11.000Z" },
    ]);
    expect(linha.metadata).toMatchObject({
      gravacao_crm: { caminho: `${ORG}/ligacoes/lig-1.mp3`, origem: "api4com", tipo: "audio/mpeg" },
      transcricao: { situacao: "pronta", modelo: "whisper-1", segundos: 4 },
      api4com: { gravacao: "https://listener.api4com.com/files/listen/a.mp3" },
    });
  });

  it("gravação da API4COM ainda não pronta espera 5 minutos sem contar falha", async () => {
    const l = ligacao();
    const tabelas = { voice_calls: [{ ...l }] };
    const r = await transcreverLigacao(bancoFalso(tabelas), l, deps({ gravacaoDaApi4com: async () => ({ status: 404, audio: null, tipo: "" }) }));
    expect(r).toBe("esperando_gravacao");
    expect(tabelas.voice_calls[0]!.metadata).toMatchObject({ transcricao: { situacao: "falhou", tentativas: 0, proxima_em: "2026-11-12T16:05:00.000Z" } });
    expect(subidos).toEqual([]);
  });

  it("áudio já guardado (o do navegador) é baixado do armazenamento, sem passar pela API4COM", async () => {
    const api4com = vi.fn();
    const l = ligacao({ provider: "wacalls", handled_by: null, metadata: { gravacao_crm: { caminho: `${ORG}/ligacoes/lig-1.webm`, tipo: "audio/webm", bytes: 7, guardada_em: "x", origem: "navegador" } } });
    expect(await transcreverLigacao(bancoFalso({ voice_calls: [{ ...l }] }), l, deps({ gravacaoDaApi4com: api4com }))).toBe("pronta");
    expect(api4com).not.toHaveBeenCalled();
  });

  it("ligação pelo WhatsApp sem o áudio do navegador espera 15 minutos e depois fica sem áudio", async () => {
    const recente = ligacao({ provider: "wacalls", handled_by: null, metadata: {}, ended_at: "2026-11-12T15:50:00Z" });
    expect(await transcreverLigacao(bancoFalso({ voice_calls: [{ ...recente }] }), recente, deps())).toBe("esperando_gravacao");
    const velha = ligacao({ provider: "wacalls", handled_by: null, metadata: {}, ended_at: "2026-11-12T15:30:00Z" });
    const tabelas = { voice_calls: [{ ...velha }] };
    expect(await transcreverLigacao(bancoFalso(tabelas), velha, deps())).toBe("sem_audio");
    expect(tabelas.voice_calls[0]!.metadata).toMatchObject({ transcricao: { situacao: "sem_audio" } });
  });

  it("sem quem transcreva, a ligação diz por quê; com o teto estourado, diz que foi barrada", async () => {
    const l = ligacao();
    const tabelas = { voice_calls: [{ ...l }] };
    await transcreverLigacao(bancoFalso(tabelas), l, deps({ montarTranscritor: async () => ({ ok: false, motivo: "sem chave", barradoPeloTeto: false }) }));
    expect(tabelas.voice_calls[0]!.metadata).toMatchObject({ transcricao: { situacao: "sem_transcritor", motivo: "sem chave" } });
    const l2 = ligacao({ id: "lig-2" });
    const t2 = { voice_calls: [{ ...l2 }] };
    expect(await transcreverLigacao(bancoFalso(t2), l2, deps({ montarTranscritor: async () => ({ ok: false, motivo: "teto", barradoPeloTeto: true }) }))).toBe("barrada");
  });

  it("falha tenta de novo em 1 hora, até 3 vezes", async () => {
    const quebra = deps({ separar: async () => Promise.reject(new Error("ffmpeg quebrou")) });
    let l = ligacao();
    const tabelas = { voice_calls: [{ ...l }] };
    expect(await transcreverLigacao(bancoFalso(tabelas), l, quebra)).toBe("falhou");
    expect(tabelas.voice_calls[0]!.metadata).toMatchObject({ transcricao: { situacao: "falhou", tentativas: 1, proxima_em: "2026-11-12T17:00:00.000Z" } });
    l = { ...l, metadata: { ...(tabelas.voice_calls[0]!.metadata as Linha), transcricao: { situacao: "falhou", tentativas: 2 } } };
    await transcreverLigacao(bancoFalso(tabelas), l, quebra);
    expect(tabelas.voice_calls[0]!.metadata).toMatchObject({ transcricao: { tentativas: 3, proxima_em: null } });
    expect(precisaTranscrever({ ...l, metadata: tabelas.voice_calls[0]!.metadata as Linha }, new Date("2026-11-13T00:00:00Z"))).toBe(false);
  });
});

describe("o arquivo que o navegador manda", () => {
  it("só passa webm e ogg de verdade, pela assinatura, não pelo rótulo", async () => {
    const { ehAudioDaLigacao } = await import("./transcrever");
    expect(ehAudioDaLigacao(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]), "audio/webm")).toBe(true);
    expect(ehAudioDaLigacao(Buffer.from("OggS\0..."), "audio/ogg")).toBe(true);
    expect(ehAudioDaLigacao(Buffer.from("<!DOCTYPE html><html>"), "audio/webm")).toBe(false);
    expect(ehAudioDaLigacao(Buffer.from("OggS\0..."), "audio/webm")).toBe(false);
  });
});

describe("a rodada", () => {
  it("só pega empresa que ligou a gravação, pula a parada, a ligação da IA e a já transcrita", async () => {
    const tabelas: Record<string, Linha[]> = {
      organizations: [
        { id: ORG, settings: { transcricao_de_ligacoes: { ligada: true } } },
        { id: "org-parada", settings: { transcricao_de_ligacoes: { ligada: true } } },
      ],
      voice_calls: [
        { ...ligacao({ id: "humana" }), status: "ended", created_at: "2026-11-12T15:00:00Z" },
        { ...ligacao({ id: "da-ia", handled_by: "ai" }), status: "ended", created_at: "2026-11-12T15:00:00Z" },
        { ...ligacao({ id: "pronta", metadata: { transcricao: { situacao: "pronta" } } }), status: "ended", created_at: "2026-11-12T15:00:00Z" },
        { ...ligacao({ id: "de-parada", organization_id: "org-parada" }), status: "ended", created_at: "2026-11-12T15:00:00Z" },
      ],
    };
    const r = await rodarTranscricaoDasLigacoes(bancoFalso(tabelas), deps(), AGORA);
    expect(r).toEqual({ verificadas: 1, prontas: 1, sem_audio: 0, falharam: 0, esperando: 0 });
    expect(tabelas.voice_calls!.find((l) => l.id === "humana")!.transcript).toBeTruthy();
    expect(tabelas.voice_calls!.find((l) => l.id === "da-ia")!.transcript).toBeUndefined();
  });
});
