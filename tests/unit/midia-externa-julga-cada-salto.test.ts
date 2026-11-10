// @vitest-environment node
/**
 * MÍDIA DE ENDEREÇO EXTERNO: CADA SALTO É JULGADO, COM TETO E PRAZO.
 *
 * A guarda de `media_url` julgava só o primeiro endereço, e quem baixava (o
 * nodemailer no anexo do e-mail, o `fetch` do canal intermediado) seguia
 * redirecionamento sozinho. Agora a busca é do servidor, salto a salto: o novo
 * endereço passa pela guarda antes do próximo pedido, o corpo tem teto lido em
 * fluxo, e a busca inteira tem prazo.
 *
 * Nada sai para a rede: o `fetch` é dublado e os endereços públicos são
 * literais de IP (sem DNS). O que se mede é o pedido que NÃO acontece.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pedidos: Array<{ url: string; init: RequestInit }> = [];
let respostas: Array<(url: string, init: RequestInit) => Response | Promise<Response>> = [];

const rede = vi.hoisted(() => ({ enviados: [] as Array<Record<string, unknown>>, caixa: null as unknown }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = {
        select: () => q,
        eq: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/channels/zernio/credentials", () => ({
  resolveZernioCreds: async () => ({
    accountId: "conta-ficticia",
    apiKey: "sk_ficticia",
    baseUrl: "http://93.184.216.34/api",
    source: "session",
  }),
  zernioCredsFromEnv: () => null,
}));
vi.mock("@/lib/channels/email/caixa", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  caixaPeloEndereco: async () => rede.caixa,
  motivoDaRecusaDosServidores: async () => null,
  transporteSmtp: () => ({
    sendMail: async (m: Record<string, unknown>) => {
      rede.enviados.push(m);
      return { messageId: "<m@exemplo>" };
    },
  }),
}));

import { MediaTooLargeError } from "@/lib/messaging/media/types";
import { buscarMidiaExterna } from "@/lib/messaging/media/url-de-midia-externa";
import { zernioAdapter } from "@/lib/channels/adapters/zernio";
import { emailAdapter } from "@/lib/channels/email/adapter";

const PUBLICO = "http://93.184.216.34";
const OUTRO_PUBLICO = "http://93.184.216.35";

const redireciona = (para: string) => () =>
  new Response(null, { status: 302, headers: { location: para } });
const entrega = (corpo: string, tipo = "image/png") => () =>
  new Response(corpo, { status: 200, headers: { "content-type": tipo } });

let fetchOriginal: typeof globalThis.fetch;

beforeEach(() => {
  pedidos.length = 0;
  respostas = [];
  rede.enviados = [];
  fetchOriginal = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    pedidos.push({ url, init });
    const proxima = respostas.shift();
    if (!proxima) throw new Error("pedido inesperado no teste");
    return proxima(url, init);
  }) as typeof globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

describe("buscarMidiaExterna", () => {
  it.each([
    ["metadado de nuvem", "http://169.254.169.254/latest/meta-data/"],
    ["loopback", "http://127.0.0.1:6379/"],
    ["rede privada", "http://10.0.0.7/arquivo"],
    ["CGNAT", "http://100.64.0.1/arquivo"],
  ])("um 302 para %s é recusado sem o segundo pedido", async (_rotulo, interno) => {
    respostas = [redireciona(interno)];
    await expect(buscarMidiaExterna(`${PUBLICO}/foto.png`)).rejects.toThrow(/unsafe_url/);
    expect(pedidos.map((p) => p.url)).toEqual([`${PUBLICO}/foto.png`]);
  });

  it("segue o redirecionamento para outro endereço público, sempre à mão (guarda de vacuidade)", async () => {
    respostas = [redireciona(`${OUTRO_PUBLICO}/final.png`), entrega("PNG")];
    const r = await buscarMidiaExterna(`${PUBLICO}/foto.png`);
    expect(r.buffer.toString()).toBe("PNG");
    expect(r.mime).toBe("image/png");
    expect(pedidos.map((p) => p.url)).toEqual([`${PUBLICO}/foto.png`, `${OUTRO_PUBLICO}/final.png`]);
    expect(pedidos.every((p) => p.init.redirect === "manual")).toBe(true);
  });

  it("redirecionamento relativo é resolvido contra o salto atual e julgado", async () => {
    respostas = [redireciona("/outra.png"), entrega("OK")];
    const r = await buscarMidiaExterna(`${PUBLICO}/foto.png`);
    expect(r.url).toBe(`${PUBLICO}/outra.png`);
  });

  it("corpo acima do teto é cortado na leitura", async () => {
    respostas = [entrega("x".repeat(64))];
    await expect(buscarMidiaExterna(`${PUBLICO}/grande`, { maxBytes: 16 })).rejects.toBeInstanceOf(MediaTooLargeError);
  });

  it("content-length acima do teto é recusado antes de ler", async () => {
    respostas = [() => new Response("x", { status: 200, headers: { "content-length": "999999999" } })];
    await expect(buscarMidiaExterna(`${PUBLICO}/grande`, { maxBytes: 16 })).rejects.toBeInstanceOf(MediaTooLargeError);
  });

  it("redirecionamento sem fim para no teto de saltos", async () => {
    respostas = Array.from({ length: 10 }, (_, i) => redireciona(`${PUBLICO}/r${i}`));
    await expect(buscarMidiaExterna(`${PUBLICO}/inicio`)).rejects.toThrow(/too_many_redirects/);
    expect(pedidos.length).toBeLessThanOrEqual(6);
  });

  it("a busca inteira tem prazo", async () => {
    respostas = [
      (_url, init) =>
        new Promise<Response>((_ok, falha) => {
          init.signal?.addEventListener("abort", () => falha(init.signal?.reason ?? new Error("abortado")));
        }),
    ];
    await expect(buscarMidiaExterna(`${PUBLICO}/lento`, { prazoMs: 50 })).rejects.toThrow();
  });
});

describe("canal intermediado (fetchInboundMedia)", () => {
  const baixar = (url: string) =>
    zernioAdapter.fetchInboundMedia!({ organizationId: "fc000000-0000-4000-8000-000000000001", sessionRef: "conta-ficticia", url });

  it("um 302 da API do provedor para a rede interna é recusado", async () => {
    respostas = [redireciona("http://169.254.169.254/latest/meta-data/")];
    await expect(baixar(`${PUBLICO}/api/v1/media/abc`)).rejects.toThrow(/unsafe_url/);
    expect(pedidos).toHaveLength(1);
  });

  it("a chave vai só ao salto da API do provedor, e não ao destino do redirecionamento", async () => {
    respostas = [redireciona(`${OUTRO_PUBLICO}/cdn/abc.png`), entrega("PNG")];
    const r = await baixar(`${PUBLICO}/api/v1/media/abc`);
    expect(r.mime).toBe("image/png");
    expect((pedidos[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer sk_ficticia");
    expect(pedidos[1]!.init.headers as Record<string, string>).not.toHaveProperty("Authorization");
  });

  it("o corpo tem teto", async () => {
    respostas = [() => new Response("x", { status: 200, headers: { "content-length": "999999999999" } })];
    await expect(baixar(`${PUBLICO}/api/v1/media/abc`)).rejects.toBeInstanceOf(MediaTooLargeError);
  });
});

describe("anexo do e-mail", () => {
  beforeEach(() => {
    rede.caixa = {
      id: "fc000000-0000-4000-8000-000000000002",
      organizationId: "fc000000-0000-4000-8000-000000000001",
      endereco: "contato@empresa-ficticia.com",
      senha: "x",
      metadata: {},
      config: {
        nome: "Empresa",
        usuario: "contato@empresa-ficticia.com",
        imapHost: "imap.provedor-ficticio.com",
        imapPort: 993,
        smtpHost: "smtp.provedor-ficticio.com",
        smtpPort: 465,
      },
    };
  });

  const enviar = (url: string) =>
    emailAdapter.send({
      organizationId: "fc000000-0000-4000-8000-000000000001",
      sessionRef: "contato@empresa-ficticia.com",
      to: "cliente@exemplo.com",
      providerConversationId: "cliente@exemplo.com",
      kind: "document",
      media: { url, mime: "application/pdf", filename: "proposta.pdf" },
    } as never);

  it("um 302 para a rede interna não vira anexo nem e-mail", async () => {
    respostas = [redireciona("http://10.0.0.7/segredo")];
    await expect(enviar(`${PUBLICO}/proposta.pdf`)).rejects.toThrow(/unsafe_url/);
    expect(rede.enviados).toHaveLength(0);
    expect(pedidos).toHaveLength(1);
  });

  it("o anexo vai como conteúdo baixado, sem endereço para o nodemailer buscar", async () => {
    respostas = [entrega("%PDF", "application/pdf")];
    await enviar(`${PUBLICO}/proposta.pdf`);
    const anexo = (rede.enviados[0]!.attachments as Array<Record<string, unknown>>)[0]!;
    expect(Buffer.isBuffer(anexo.content)).toBe(true);
    expect(String(anexo.content)).toBe("%PDF");
    expect(anexo).not.toHaveProperty("href");
    expect(rede.enviados[0]).toMatchObject({ disableUrlAccess: true, disableFileAccess: true });
  });
});
