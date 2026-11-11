/**
 * IA LENDO ÁUDIO E IMAGEM (Bloco 6, passo 6.1 do pós-virada).
 *
 * Três peças que o atendente e o modelo precisam ver iguais:
 * 1. mídia não lida chega ao modelo como NÃO lida (antes ia com a moldura
 *    "já processei, trate como se tivesse visto", e o convite era inventar);
 * 2. o turno registra se a IA viu o arquivo ou leu a descrição;
 * 3. o balão mostra a descrição, o modo de leitura e o motivo da falha.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MediaRenderer } from "@/components/inbox/media/MediaRenderer";
import {
  buildNativeMediaPartsComLeitura,
  registrarLeituraDaMidia,
} from "@/lib/agent-engine/agent/media-parts";
import { corpoDaMensagem } from "@/lib/agent-engine/edge/crm/get-lead-context";
import { MARCADOR_NAO_LIDA } from "@/lib/messaging/media/derivable";
import type { Message } from "@/lib/types/messaging";

describe("mídia não lida chega ao modelo como não lida", () => {
  const linha = {
    type: "audio",
    body: null,
    media_url: null,
    media_storage_path: "org/conv/a.ogg",
    media_derived_text: MARCADOR_NAO_LIDA,
  };

  it("sem a moldura que manda tratar como visto", () => {
    const corpo = corpoDaMensagem(linha as never);
    expect(corpo).not.toMatch(/já processou/);
    expect(corpo).not.toMatch(/NUNCA responda que não/);
    expect(corpo).toMatch(/NÃO conseguiu ler/);
    expect(corpo).toMatch(/Não suponha/);
    // Começa como toda moldura de mídia: quem separa o que o cliente digitou a reconhece.
    expect(corpo.startsWith("[Mídia do cliente:")).toBe(true);
  });

  it("a legenda do cliente continua junto", () => {
    expect(corpoDaMensagem({ ...linha, type: "image", body: "meu comprovante" } as never)).toContain(
      "Legenda do cliente: meu comprovante",
    );
  });

  it("mídia lida segue com a moldura de sempre", () => {
    const corpo = corpoDaMensagem({ ...linha, media_derived_text: "Comprovante de PIX de R$ 150,00" } as never);
    expect(corpo).toMatch(/já processou/);
    expect(corpo).toContain("Conteúdo: Comprovante de PIX de R$ 150,00");
  });
});

function admin(ok = true) {
  return {
    storage: {
      from: () => ({
        download: vi.fn(async () =>
          ok ? { data: new Blob([new Uint8Array([1, 2, 3])]), error: null } : { data: null, error: { message: "x" } },
        ),
      }),
    },
  };
}

const img = { direction: "inbound" as const, body: "[image]", sent_at: "t", type: "image", media_storage_path: "o/c/m.jpg", media_mime: "image/jpeg" };
const aud = { direction: "inbound" as const, body: "[audio]", sent_at: "t", type: "audio", media_storage_path: "o/c/a.ogg", media_mime: "audio/ogg" };

describe("o turno sabe como leu a mídia", () => {
  it("modelo que enxerga, com entrada multimodal: nativa", async () => {
    const r = await buildNativeMediaPartsComLeitura({ organizationId: "o", messages: [img], provider: "anthropic", model: "claude-haiku-5-5", multimodalInput: true, admin: admin() as never });
    expect(r.leitura).toEqual({ storagePath: "o/c/m.jpg", modo: "nativa" });
    expect(r.parts).toHaveLength(1);
  });

  it("modelo que não enxerga: descrição", async () => {
    const r = await buildNativeMediaPartsComLeitura({ organizationId: "o", messages: [img], provider: "nova-ia", model: "x", multimodalInput: true, admin: admin() as never });
    expect(r.leitura?.modo).toBe("descricao");
    expect(r.parts).toEqual([]);
  });

  it("entrada multimodal desligada: descrição, mesmo em modelo que enxerga", async () => {
    const r = await buildNativeMediaPartsComLeitura({ organizationId: "o", messages: [img], provider: "anthropic", model: "claude-haiku-5-5", multimodalInput: false, admin: admin() as never });
    expect(r.leitura?.modo).toBe("descricao");
  });

  it("arquivo que não desceu: descrição", async () => {
    const r = await buildNativeMediaPartsComLeitura({ organizationId: "o", messages: [img], provider: "anthropic", model: "claude-haiku-5-5", multimodalInput: true, admin: admin(false) as never });
    expect(r.leitura?.modo).toBe("descricao");
  });

  it("áudio: transcrição; texto puro: nada a registrar", async () => {
    const a = await buildNativeMediaPartsComLeitura({ organizationId: "o", messages: [aud], provider: "anthropic", model: "claude-haiku-5-5", multimodalInput: true, admin: admin() as never });
    expect(a.leitura?.modo).toBe("transcricao");
    const t = await buildNativeMediaPartsComLeitura({ organizationId: "o", messages: [{ direction: "inbound", body: "oi", sent_at: "t" }], provider: "anthropic", model: "x", multimodalInput: true, admin: admin() as never });
    expect(t.leitura).toBeNull();
  });

  it("o registro junta à metadata da mensagem, filtrando pela organização", async () => {
    const filtros: Array<[string, unknown]> = [];
    let gravado: Record<string, unknown> | null = null;
    const chain = {
      select: () => chain,
      eq: (c: string, v: unknown) => {
        filtros.push([c, v]);
        return chain;
      },
      limit: () => chain,
      maybeSingle: async () => ({ data: { id: "m1", metadata: { outra: 1 } }, error: null }),
      update: (patch: Record<string, unknown>) => {
        gravado = patch;
        return chain;
      },
    };
    await registrarLeituraDaMidia({ from: () => chain } as never, {
      organizationId: "org1",
      leitura: { storagePath: "o/c/m.jpg", modo: "descricao" },
      provider: "anthropic",
      model: "claude-haiku-5-5",
      em: new Date("2026-11-02T12:00:00Z"),
    });
    expect(filtros).toContainEqual(["organization_id", "org1"]);
    expect(filtros).toContainEqual(["media_storage_path", "o/c/m.jpg"]);
    expect(gravado).toEqual({
      metadata: {
        outra: 1,
        leitura_da_ia: { modo: "descricao", provider: "anthropic", model: "claude-haiku-5-5", em: "2026-11-02T12:00:00.000Z" },
      },
    });
  });
});

function msg(over: Partial<Message>): Message {
  return {
    id: "m1",
    conversation_id: "c1",
    contact_id: "ct1",
    channel_session_id: "s1",
    external_id: "x1",
    type: "image",
    direction: "inbound",
    status: "delivered",
    body: null,
    media_url: "http://waha/file",
    media_mime: "image/jpeg",
    media_size_bytes: null,
    media_storage_path: "o/c/m.jpg",
    media_derived_text: null,
    media_derived_status: null,
    sent_via: "external_device",
    sent_at: "2026-11-02T12:00:00.000Z",
    metadata: {},
    created_at: "2026-11-02T12:00:00.000Z",
    ...over,
  } as Message;
}

const DEPOIS = Date.parse("2026-11-03T12:00:00.000Z");

describe("o balão mostra como a IA leu", () => {
  it("imagem lida pela descrição: o selo e o texto que a IA usou", () => {
    render(
      <MediaRenderer
        agora={DEPOIS}
        message={msg({
          media_derived_status: "ready",
          media_derived_text: "Comprovante de PIX de R$ 150,00 para Clínica Sorriso",
          metadata: { leitura_da_ia: { modo: "descricao" } },
        })}
      />,
    );
    expect(screen.getByText("A IA leu pela descrição")).toBeInTheDocument();
    expect(screen.getByTestId("descricao-da-midia")).toHaveTextContent("Comprovante de PIX de R$ 150,00");
  });

  it("imagem vista pelo modelo: o selo diz isso", () => {
    render(
      <MediaRenderer
        agora={DEPOIS}
        message={msg({ media_derived_status: "ready", media_derived_text: "Foto de um sorriso", metadata: { leitura_da_ia: { modo: "nativa" } } })}
      />,
    );
    expect(screen.getByText("A IA viu o arquivo")).toBeInTheDocument();
  });

  it("áudio longo: o motivo aparece no balão, em vez de nada", () => {
    render(
      <MediaRenderer
        agora={DEPOIS}
        message={msg({
          type: "audio",
          media_mime: "audio/ogg",
          media_derived_status: "failed",
          media_derived_text: MARCADOR_NAO_LIDA,
          metadata: { media_derived_motivo: "o áudio tem 12 min 30 s, acima do limite de 5 min para a IA responder sozinha" },
        })}
      />,
    );
    expect(screen.getByTestId("midia-nao-lida-pela-ia")).toHaveTextContent(
      "A IA não leu este arquivo: o áudio tem 12 min 30 s",
    );
  });

  it("o marcador nunca aparece como se fosse descrição", () => {
    render(<MediaRenderer agora={DEPOIS} message={msg({ media_derived_status: "ready", media_derived_text: MARCADOR_NAO_LIDA })} />);
    expect(screen.queryByTestId("leitura-da-ia")).toBeNull();
  });

  it("mídia que a equipe mandou não ganha selo", () => {
    render(
      <MediaRenderer
        agora={DEPOIS}
        message={msg({ direction: "outbound", media_derived_status: "ready", media_derived_text: "Foto" })}
      />,
    );
    expect(screen.queryByTestId("leitura-da-ia")).toBeNull();
  });
});
