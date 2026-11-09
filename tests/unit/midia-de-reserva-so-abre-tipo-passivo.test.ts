/**
 * A MÍDIA AINDA NÃO PERSISTIDA SÓ ABRE NO NAVEGADOR QUANDO O TIPO É PASSIVO.
 *
 * Sem `media_storage_path`, `GET /api/v1/messages/[id]/media` devolve os bytes
 * do canal na origem do CRM. O tipo vem de fora; HTML, SVG ou XML abertos ali
 * rodariam script com a sessão de quem clicasse no cartão. A rota real é
 * chamada com o canal devolvendo cada tipo, e o que se mede é a resposta:
 * tipo final, forma de entrega e os dois cabeçalhos de contenção.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const MENSAGEM = "f4000000-0000-4000-8000-000000000011";

const estado = vi.hoisted(() => ({
  mensagem: {} as Record<string, unknown>,
  buscarNoCanal: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "usuario" } }, error: null }) },
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: estado.mensagem, error: null }),
      };
      return query;
    },
  }),
}));
vi.mock("@/lib/auth/server", () => ({ loadAuthUser: async () => ({ idioma: "pt-BR" }) }));
vi.mock("@/lib/auth/require-role", () => ({
  orgAtivaDaApi: async () => ({ ok: true, org: { orgId: "f4000000-0000-4000-8000-000000000010" } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: { from: () => ({ createSignedUrl: vi.fn(), download: vi.fn() }) },
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: { id: "sessao", provider: "waha" }, error: null }),
      };
      return query;
    },
  }),
}));
vi.mock("@/lib/channels", () => ({
  CHANNEL_SESSION_REF_COLUMNS: "id",
  DEFAULT_CHANNEL_PROVIDER: "waha",
  getAdapter: () => ({ fetchInboundMedia: estado.buscarNoCanal }),
  resolveSessionRef: () => "sessao",
}));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({
  checkRateLimit: async () => ({ allowed: true }),
}));

import { GET } from "@/app/api/v1/messages/[id]/media/route";

function pedir(consulta = "") {
  return GET(new Request(`https://app.example/api/v1/messages/${MENSAGEM}/media${consulta}`) as never, {
    params: Promise.resolve({ id: MENSAGEM }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  estado.mensagem = {
    id: MENSAGEM,
    media_storage_path: null,
    media_url: "http://localhost:3000/api/files/sessao/ABC.bin",
    media_mime: null,
    media_size_bytes: null,
    metadata: {},
    channel_session_id: "sessao",
  };
});

function canalDevolve(mime: string) {
  estado.buscarNoCanal.mockResolvedValueOnce({ buffer: Buffer.from("bytes"), mime });
}

describe("reserva da mídia do canal", () => {
  it.each([
    "text/html",
    "text/html; charset=utf-8",
    "image/svg+xml",
    "application/xhtml+xml",
    "text/xml",
    "application/javascript",
    "application/octet-stream",
    "",
    "image",
    "image/png/extra",
  ])("tipo %j sai como download opaco", async (mime) => {
    canalDevolve(mime);
    const r = await pedir();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/octet-stream");
    expect(r.headers.get("content-disposition")).toBe("attachment");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toBe("sandbox");
  });

  it.each([
    ["image/jpeg", "image/jpeg"],
    ["image/png", "image/png"],
    ["image/webp", "image/webp"],
    ["audio/ogg; codecs=opus", "audio/ogg"],
    ["audio/mpeg", "audio/mpeg"],
    ["video/mp4", "video/mp4"],
    ["application/mp4", "application/mp4"],
    ["application/pdf", "application/pdf"],
    ["IMAGE/JPEG", "image/jpeg"],
  ])("tipo passivo %j abre no navegador como %j", async (mime, esperado) => {
    canalDevolve(mime);
    const r = await pedir();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe(esperado);
    expect(r.headers.get("content-disposition")).toBe("inline");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    // O PDF fica sem sandbox, porque o Chrome não abre o visualizador numa página em sandbox.
    expect(r.headers.get("content-security-policy")).toBe(esperado === "application/pdf" ? null : "sandbox");
    expect(await r.text()).toBe("bytes");
  });

  it("download com nome original leva o nome, e o tipo ativo continua opaco", async () => {
    estado.mensagem.metadata = { media_filename: "Relatorio.html" };
    canalDevolve("text/html");
    const r = await pedir("?baixar=1");
    expect(r.headers.get("content-type")).toBe("application/octet-stream");
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="Relatorio\.html"/);
    expect(r.headers.get("content-security-policy")).toBe("sandbox");
  });
});
