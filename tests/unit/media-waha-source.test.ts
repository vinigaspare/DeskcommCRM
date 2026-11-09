import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchWahaMedia } from "@/lib/messaging/media/waha-source";
import { MediaTooLargeError } from "@/lib/messaging/media/types";

const WAHA_BASE = "http://localhost:3030";

describe("fetchWahaMedia", () => {
  beforeEach(() => {
    vi.stubEnv("WAHA_API_BASE_URL", WAHA_BASE);
    vi.stubEnv("WAHA_API_KEY", "hash123");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("baixa a mídia com X-Api-Key e retorna buffer + mime", async () => {
    const bytes = new Uint8Array([1, 2, 3]).buffer;
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(bytes, { status: 200, headers: { "content-type": "image/jpeg" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const media = await fetchWahaMedia(`${WAHA_BASE}/api/files/abc.jpg`);
    expect(media.mime).toBe("image/jpeg");
    expect(media.buffer.byteLength).toBe(3);
    expect(fetchMock).toHaveBeenCalledWith(
      `${WAHA_BASE}/api/files/abc.jpg`,
      expect.objectContaining({ headers: { "X-Api-Key": "hash123" } }),
    );
  });

  it("reescreve host arbitrário p/ a base do WAHA (anti-SSRF por construção)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(new ArrayBuffer(2), { status: 200, headers: { "content-type": "image/jpeg" } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await fetchWahaMedia("http://evil.example.com/api/files/x.jpg?q=1");
    expect(fetchMock).toHaveBeenCalledWith(
      `${WAHA_BASE}/api/files/x.jpg?q=1`,
      expect.anything(),
    );
  });

  it("reescreve a porta interna anunciada pelo WAHA p/ a base real", async () => {
    // WAHA anuncia localhost:3000 (porta interna do container); no host é 3030.
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(new ArrayBuffer(2), { status: 200, headers: { "content-type": "image/webp" } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await fetchWahaMedia("http://localhost:3000/api/files/sessao/sticker.webp");
    expect(fetchMock).toHaveBeenCalledWith(
      `${WAHA_BASE}/api/files/sessao/sticker.webp`,
      expect.anything(),
    );
  });

  it("propaga status HTTP de erro", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    await expect(fetchWahaMedia(`${WAHA_BASE}/api/files/gone.jpg`)).rejects.toThrow(
      "waha_media_404",
    );
  });

  it("rejeita mídia acima de 50MB", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(new ArrayBuffer(8), {
          status: 200,
          headers: { "content-type": "video/mp4", "content-length": String(60 * 1024 * 1024) },
        }),
      ),
    );
    await expect(fetchWahaMedia(`${WAHA_BASE}/api/files/big.mp4`)).rejects.toThrow(
      MediaTooLargeError,
    );
  });

  it("usa hintMime quando o content-type vem vazio", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(new ArrayBuffer(2), { status: 200 })),
    );
    const media = await fetchWahaMedia(`${WAHA_BASE}/api/files/x`, "audio/ogg; codecs=opus");
    expect(media.mime).toBe("audio/ogg; codecs=opus");
  });

  it("mapeia mediaUrl malformada p/ waha_media_untrusted_host", async () => {
    await expect(fetchWahaMedia("not-a-url")).rejects.toThrow("waha_media_untrusted_host");
  });
});

/**
 * A chave do WAHA só sai para a rota de arquivos do próprio WAHA, na pasta da
 * sessão da mensagem. O critério de cada recusa é o `fetch` NÃO ter sido
 * chamado: recusar depois de buscar deixaria a chave sair do mesmo jeito.
 */
describe("fetchWahaMedia só busca arquivo do WAHA", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.stubEnv("WAHA_API_BASE_URL", WAHA_BASE);
    vi.stubEnv("WAHA_API_KEY", "hash123");
    fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(new ArrayBuffer(2), { status: 200, headers: { "content-type": "image/jpeg" } }),
      );
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("caminho que começa com // não troca o host da base", async () => {
    await expect(
      fetchWahaMedia("https://publico.example//outro-host.example/api/files/x.jpg"),
    ).rejects.toThrow("waha_media_untrusted_host");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["outra rota da API", "http://localhost:3000/api/sessions"],
    ["mensagens de uma conversa", "http://localhost:3000/api/default/chats/5511900000000@c.us/messages"],
    ["subida de pasta", "http://localhost:3000/api/files/../sessions"],
    ["barra codificada", "http://localhost:3000/api/files/sessao%2F..%2F..%2Fsessions"],
    ["pasta além da sessão", "http://localhost:3000/api/files/sessao/sub/arquivo.jpg"],
    ["rota de arquivos sem arquivo", "http://localhost:3000/api/files/"],
  ])("recusa %s sem chamar o WAHA", async (_rotulo, url) => {
    await expect(fetchWahaMedia(url, null, "sessao")).rejects.toThrow("waha_media_untrusted_path");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("recusa arquivo da pasta de outra sessão", async () => {
    await expect(
      fetchWahaMedia("http://localhost:3000/api/files/outra/ABC.jpg", null, "sessao"),
    ).rejects.toThrow("waha_media_untrusted_path");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("busca o arquivo da pasta da própria sessão (guarda de vacuidade)", async () => {
    const media = await fetchWahaMedia("http://localhost:3000/api/files/sessao/ABC.jpg", null, "sessao");
    expect(media.mime).toBe("image/jpeg");
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      `${WAHA_BASE}/api/files/sessao/ABC.jpg`,
      expect.objectContaining({ headers: { "X-Api-Key": "hash123" } }),
    );
  });

  it("aceita o formato sem a pasta da sessão", async () => {
    await fetchWahaMedia("http://waha.test/api/files/AAA003.jpeg", null, "sessao");
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${WAHA_BASE}/api/files/AAA003.jpeg`, expect.anything());
  });
});
