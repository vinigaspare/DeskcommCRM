/**
 * ENVIO COM `media_url`: O CANAL RECEBE A URL ASSINADA DO NOSSO STORAGE.
 *
 * O gateway do canal baixava a `media_url` sozinho, de dentro da rede do
 * servidor, e seguia redirecionamento sem guarda. Agora o servidor baixa salto
 * a salto (`buscarMidiaExterna`), sobe o arquivo em `whatsapp-media` no caminho
 * canônico da mensagem, grava o ponteiro na linha e entrega ao canal só a URL
 * assinada. Busca recusada falha a mensagem com motivo, e o endereço externo
 * nunca chega ao canal.
 *
 * Nada sai para a rede: um `fetch` dublado responde pelo endereço externo
 * (literal de IP público, sem DNS) e pelo WAHA, e o Storage é dublado.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import type { HandlerCtx } from "@/lib/api/handlers/types";
import type { SendMessageInput } from "@/lib/schemas";
import { criarDubleDoHandler } from "@/tests/helpers/duble-do-handler";

const ORG = "fc000000-0000-4000-8000-000000000001";
const CONV = "fc000000-0000-4000-8000-000000000002";
const CONTACT = "fc000000-0000-4000-8000-000000000003";
const SESSION = "fc000000-0000-4000-8000-000000000004";
const USER = "fc000000-0000-4000-8000-000000000005";
const WAHA_BASE = "http://localhost:3030";
const EXTERNO = "http://93.184.216.34";
const ASSINADA = "https://storage.exemplo/storage/v1/object/sign/whatsapp-media/objeto?token=t";

const storage = vi.hoisted(() => ({
  uploads: [] as Array<{ caminho: string; tamanho: number; contentType: string }>,
  ponteiros: [] as Array<{ patch: Record<string, unknown>; filtros: Array<[string, unknown]> }>,
  assinados: [] as string[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        upload: async (caminho: string, buffer: Buffer, o: { contentType: string }) => {
          storage.uploads.push({ caminho, tamanho: buffer.byteLength, contentType: o.contentType });
          return { data: { path: caminho }, error: null };
        },
        createSignedUrl: async (caminho: string) => {
          storage.assinados.push(caminho);
          return { data: { signedUrl: ASSINADA }, error: null };
        },
      }),
    },
    from: () => {
      const registro = { patch: {} as Record<string, unknown>, filtros: [] as Array<[string, unknown]> };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = {
        update: (patch: Record<string, unknown>) => ((registro.patch = patch), storage.ponteiros.push(registro), q),
        eq: (coluna: string, valor: unknown) => (registro.filtros.push([coluna, valor]), q),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}) }));

const conversa = {
  id: CONV,
  organization_id: ORG,
  contact_id: CONTACT,
  channel_session_id: SESSION,
  is_group: false,
  group_chat_id: null,
  contacts: { phone_number: "+5531999998888", wa_identity: null, is_blocked: false },
  channel_sessions: { provider: "waha", waha_session_name: "default", status: "WORKING", archived_at: null },
};

const ctx: HandlerCtx = { organization_id: ORG, actor: { type: "user", id: USER }, requestId: "req-1" };

const pedidos: string[] = [];
let externo: (url: string) => Response;

function envio(over: Partial<SendMessageInput>): SendMessageInput {
  return { conversation_id: CONV, type: "image", ...over } as SendMessageInput;
}

const chamadasAoWaha = () => pedidos.filter((u) => u.startsWith(WAHA_BASE));
const corpoDoEnvio = (fetchMock: ReturnType<typeof vi.fn>) => {
  const chamada = fetchMock.mock.calls.find(([u]) => String(u).startsWith(`${WAHA_BASE}/api/send`));
  return chamada ? (JSON.parse(String((chamada[1] as RequestInit).body)) as { file?: { url?: string } }) : null;
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubEnv("WAHA_API_BASE_URL", WAHA_BASE);
  vi.stubEnv("WAHA_API_KEY", "hash-ficticio");
  storage.uploads = [];
  storage.ponteiros = [];
  storage.assinados = [];
  pedidos.length = 0;
  externo = () => new Response("JPEG", { status: 200, headers: { "content-type": "image/jpeg" } });
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    pedidos.push(url);
    if (url.startsWith(EXTERNO)) return externo(url);
    if (url.startsWith(WAHA_BASE)) return Response.json({ id: { _serialized: "MEDIA1" } });
    throw new Error(`pedido inesperado: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("envio com media_url externa", () => {
  it("baixa, guarda na pasta da empresa e entrega ao canal só a URL assinada", async () => {
    const duble = criarDubleDoHandler({ conversation: conversa });
    const msg = await sendMessageHandler(duble.supabase, ctx, envio({ media_url: `${EXTERNO}/foto.jpg`, media_mime: "image/jpeg" }));

    expect(msg.status).toBe("sent");
    expect(storage.uploads).toHaveLength(1);
    const caminho = storage.uploads[0]!.caminho;
    expect(caminho).toBe(`${ORG}/${CONV}/${msg.id}.jpg`);
    expect(storage.assinados).toEqual([caminho]);
    // O ponteiro na linha é o que a poda de mídia lê.
    expect(storage.ponteiros[0]).toMatchObject({
      patch: { media_storage_path: caminho, media_mime: "image/jpeg", media_size_bytes: 4 },
      filtros: [
        ["organization_id", ORG],
        ["id", msg.id],
      ],
    });
    expect(corpoDoEnvio(fetchMock)?.file?.url).toBe(ASSINADA);
    expect(JSON.stringify(fetchMock.mock.calls.filter(([u]) => String(u).startsWith(WAHA_BASE)))).not.toContain(EXTERNO);
  });

  it.each([
    ["metadado de nuvem", "http://169.254.169.254/latest/meta-data/"],
    ["serviço do compose", "http://172.18.0.5:6379/"],
  ])("um 302 para %s falha a mensagem com motivo e nada vai ao canal", async (_rotulo, interno) => {
    externo = () => new Response(null, { status: 302, headers: { location: interno } });
    const duble = criarDubleDoHandler({ conversation: conversa });
    const msg = await sendMessageHandler(duble.supabase, ctx, envio({ media_url: `${EXTERNO}/foto.jpg` }));

    expect(msg.status).toBe("failed");
    expect(msg.error_code).toBe("midia_externa_recusada");
    expect(String(msg.error_message)).toMatch(/Nada foi enviado/);
    expect(chamadasAoWaha()).toEqual([]);
    expect(storage.uploads).toEqual([]);
    expect(pedidos.filter((u) => !u.startsWith(WAHA_BASE))).toEqual([`${EXTERNO}/foto.jpg`]);
  });

  it("endereço fora do ar falha a mensagem e não cai no endereço externo", async () => {
    externo = () => new Response("erro", { status: 500 });
    const duble = criarDubleDoHandler({ conversation: conversa });
    const msg = await sendMessageHandler(duble.supabase, ctx, envio({ media_url: `${EXTERNO}/foto.jpg` }));

    expect(msg.status).toBe("failed");
    expect(msg.error_code).toBe("midia_externa_indisponivel");
    expect(chamadasAoWaha()).toEqual([]);
  });

  it("tipo fora da lista do upload é guardado como binário", async () => {
    externo = () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } });
    const duble = criarDubleDoHandler({ conversation: conversa });
    const msg = await sendMessageHandler(duble.supabase, ctx, envio({ type: "document", media_url: `${EXTERNO}/pagina` }));

    expect(msg.status).toBe("sent");
    expect(storage.uploads[0]).toMatchObject({ contentType: "application/octet-stream" });
    expect(storage.uploads[0]!.caminho).toMatch(/\.bin$/);
  });
});
