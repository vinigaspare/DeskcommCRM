/**
 * ÁUDIO LONGO DEMAIS VAI PARA UMA PESSOA (Bloco 6, passo 6.1 do pós-virada).
 *
 * Um áudio de cliente acima de 5 minutos não é transcrito nem respondido pela
 * IA: a conversa passa para a equipe ANTES de a derivação terminar (o dreno do
 * turno espera esse fim), a mensagem fica `failed` com o motivo que o balão
 * mostra, e a Central ganha o aviso. O áudio do atendente não passa nada.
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

describe("áudio do cliente acima de 5 minutos", () => {
  it("passa a conversa para a equipe ANTES de marcar a leitura como terminada", async () => {
    audio = audioDe(12 * 60 + 30);
    const r = await deriveMessageMedia(evento);

    expect(r).toMatchObject({ status: "skipped", detail: "audio_longo_demais" });
    expect(ordem).toEqual(["handoff", "update:failed"]);
    expect(triggerHandoffMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org1",
        conversationId: "conv1",
        reason: "low_confidence",
        motivoTexto: expect.stringContaining("12 min 30 s"),
        metadata: expect.objectContaining({ gatilho: "audio_longo", segundos: 750 }),
      }),
    );
  });

  it("não chama a transcrição, e o motivo fica na mensagem para o balão mostrar", async () => {
    audio = audioDe(6 * 60);
    await deriveMessageMedia(evento);
    expect(deriveMediaTextMock).not.toHaveBeenCalled();
    const falha = updates.find((u) => u.media_derived_status === "failed")!;
    expect((falha.metadata as Record<string, unknown>).media_derived_motivo).toMatch(
      /o áudio tem 6 min, acima do limite de 5 min/,
    );
  });

  it("abre o aviso na Central dizendo que a conversa foi para a equipe", async () => {
    audio = audioDe(6 * 60);
    await deriveMessageMedia(evento);
    expect(inboxInsertMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(inboxInsertMock.mock.calls[0]![0])).toContain("está com uma pessoa da equipe");
  });
});

describe("o que não passa para ninguém", () => {
  it("áudio longo mandado pelo atendente do celular não é pergunta de cliente", async () => {
    // O que o atendente manda pelo celular entra como saída.
    messageRow.direction = "outbound";
    audio = audioDe(10 * 60);
    await deriveMessageMedia(evento);
    expect(triggerHandoffMock).not.toHaveBeenCalled();
  });
});

describe("o aviso diz a verdade sobre a passagem", () => {
  it("conversa que já é de uma pessoa: a IA não está no comando, o aviso diz isso", async () => {
    triggerHandoffMock.mockResolvedValueOnce({ triggered: false, reason: "nao_elegivel:conversa_de_humano" });
    audio = audioDe(6 * 60);
    await deriveMessageMedia(evento);
    const aviso = JSON.stringify(inboxInsertMock.mock.calls[0]![0]);
    expect(aviso).toContain("está com uma pessoa da equipe");
    expect(aviso).toContain("Ouça o áudio na conversa e responda o cliente.");
    expect(aviso).not.toContain("Provedores");
  });

  it("passagem que falhou: o aviso pede que alguém assuma, sem afirmar que já passou", async () => {
    triggerHandoffMock.mockResolvedValueOnce({ triggered: false, reason: "orchestrator_error" });
    audio = audioDe(6 * 60);
    await deriveMessageMedia(evento);
    const aviso = JSON.stringify(inboxInsertMock.mock.calls[0]![0]);
    expect(aviso).toContain("abra a conversa e assuma o atendimento");
    expect(aviso).not.toContain("está com uma pessoa da equipe");
  });
});
