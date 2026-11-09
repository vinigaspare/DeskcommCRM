/**
 * A DURAÇÃO QUE DECIDE A GUARDA DOS 5 MINUTOS É MEDIDA, NÃO LIDA.
 *
 * O cabeçalho de um Ogg é escrito por quem gerou o arquivo, e os outros
 * formatos nem declaram duração. A guarda passa a medir decodificando: o que
 * o arquivo declara curto mas dura mais não vai para a transcrição paga, e o
 * áudio que não dá para medir também não vai (a conversa passa para a equipe).
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { ordem, updates, inboxInsertMock, triggerHandoffMock, deriveMediaTextMock } = vi.hoisted(() => {
  const ordem: string[] = [];
  return {
    ordem,
    updates: [] as Array<Record<string, unknown>>,
    inboxInsertMock: vi.fn(),
    triggerHandoffMock: vi.fn(async (_entrada: unknown) => {
      ordem.push("handoff");
      return { triggered: true, reason: "ok" };
    }),
    deriveMediaTextMock: vi.fn(async () => "transcrição"),
  };
});
let messageRow: Record<string, unknown>;
let audio: Buffer;

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      const linha =
        tabela === "messages" ? messageRow : tabela === "conversations" ? { contact_id: "ct1" } : null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const terminais: any = {
        maybeSingle: async () => ({ data: linha, error: null }),
        insert: async (row: Record<string, unknown>) => {
          if (tabela === "agent_inbox_items") inboxInsertMock(row);
          return { error: null };
        },
        update: (patch: Record<string, unknown>) => {
          ordem.push(`update:${String(patch.media_derived_status)}`);
          updates.push(patch);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const chain: any = new Proxy(
            {
              then: (ok: (v: unknown) => void) => Promise.resolve({ data: [messageRow], error: null }).then(ok),
            },
            { get: (alvo, prop) => (prop in alvo ? alvo[prop as keyof typeof alvo] : () => chain) },
          );
          return chain;
        },
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const chain: any = new Proxy(terminais, {
        get: (alvo, prop) => (prop in alvo ? alvo[prop as keyof typeof alvo] : () => chain),
      });
      return chain;
    },
    storage: {
      from: () => ({
        download: async () => ({ data: new Blob([new Uint8Array(audio)]), error: null }),
      }),
    },
  }),
}));

vi.mock("@/lib/contacts/contato-pessoal", () => ({
  lerPessoalDaConversa: async () => ({ pessoal: false, erro: null }),
}));

vi.mock("@/lib/ai/handoff/orchestrator", () => ({ triggerHandoff: triggerHandoffMock }));

vi.mock("@/lib/messaging/media/derive", () => ({ deriveMediaText: deriveMediaTextMock }));

const medida = vi.hoisted(() => ({ segundos: 8 as number | null }));
vi.mock("@/lib/messaging/media/medir-duracao", () => ({ medirDuracaoDecodificando: async () => medida.segundos }));

import { deriveMessageMedia } from "@/workers/media-derive-worker";

/** A nota de voz real de 8 s com o fim reescrito para `segundos`. */
function audioDe(segundos: number): Buffer {
  const b = Buffer.from(readFileSync("tests/fixtures/midia/audio-curto.ogg"));
  const ultima = b.lastIndexOf(Buffer.from("OggS", "latin1"));
  const preSkip = b.readUInt16LE(b.indexOf(Buffer.from("OpusHead", "latin1")) + 10);
  b.writeBigInt64LE(BigInt(segundos * 48_000 + preSkip), ultima + 6);
  return b;
}

const evento = {
  id: "ev1",
  organization_id: "org1",
  event_type: "media.derive_requested",
  entity_id: "msg1",
  payload: { message_id: "msg1" },
  attempts: 0,
} as never;

beforeEach(() => {
  ordem.length = 0;
  updates.length = 0;
  vi.clearAllMocks();
  messageRow = {
    id: "msg1",
    organization_id: "org1",
    conversation_id: "conv1",
    type: "audio",
    media_mime: "audio/ogg; codecs=opus",
    media_storage_path: "org1/conv1/msg1.ogg",
    media_derived_status: null,
    metadata: {},
    direction: "inbound",
    // Como a entrada do WhatsApp grava a mensagem do cliente (lib/waha/ingest.ts).
    sent_via: "external_device",
    created_at: "2026-11-02T12:00:00Z",
  };
});

describe("a guarda mede o áudio do cliente", () => {
  it("o arquivo declara 30 s, a medição acha 12 min: vai para a equipe, sem transcrição", async () => {
    audio = audioDe(30);
    medida.segundos = 12 * 60;
    const r = await deriveMessageMedia(evento);
    expect(r).toMatchObject({ status: "skipped", detail: "audio_longo_demais" });
    expect(deriveMediaTextMock).not.toHaveBeenCalled();
    expect(triggerHandoffMock).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ gatilho: "audio_longo", segundos: 720 }) }),
    );
  });

  it("não deu para medir: não vai para a transcrição, a conversa passa para a equipe e o motivo fica na mensagem", async () => {
    audio = Buffer.from("isto não é áudio");
    medida.segundos = null;
    const r = await deriveMessageMedia(evento);
    expect(r).toMatchObject({ status: "skipped", detail: "audio_sem_duracao_medida" });
    expect(deriveMediaTextMock).not.toHaveBeenCalled();
    expect(ordem).toEqual(["handoff", "update:failed"]);
    const falha = updates.find((u) => u.media_derived_status === "failed")!;
    expect((falha.metadata as Record<string, unknown>).media_derived_motivo).toMatch(/não foi possível medir a duração/);
    expect(inboxInsertMock).toHaveBeenCalledTimes(1);
  });

  it("CONTROLE: medido curto, a guarda deixa passar (nem passagem nem motivo de duração)", async () => {
    // Daqui em diante o handler segue para a escada de transcrição, que este
    // dublê não monta: o que se prova é que a guarda não recusou.
    audio = audioDe(8);
    medida.segundos = 8;
    const r = await deriveMessageMedia(evento);
    expect(["audio_longo_demais", "audio_sem_duracao_medida"]).not.toContain((r as { detail?: string }).detail);
    expect(triggerHandoffMock).not.toHaveBeenCalled();
    const motivos = updates.map((u) => String((u.metadata as Record<string, unknown> | undefined)?.media_derived_motivo ?? ""));
    expect(motivos.some((m) => /duração|limite de 5 min/.test(m))).toBe(false);
  });
});
