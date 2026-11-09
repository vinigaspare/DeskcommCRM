import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A rota `/api/v1/webhooks/waha/[token]` só atende sessão do WAHA.
 *
 * A coluna `channel_sessions.webhook_path_token` serve a mais de um provedor: no
 * chat do site ela é a chave pública colada no código do site, e no Zernio é o
 * token da rota de canal, que tem assinatura própria. Esta rota resolve a sessão
 * pelo token, e um token de outro provedor tem de responder como token
 * desconhecido, sem arquivar nem ingerir nada.
 *
 * O banco aqui é uma tabela em memória que APLICA os filtros que a rota pede,
 * para o teste medir a pergunta que a rota faz, e não uma resposta pronta.
 */

const ORG = "f5000000-0000-4000-8000-000000000001";
const TOKEN_WAHA = "token-da-sessao-do-waha-0001";
const TOKEN_SITE = "chave-publica-do-chat-do-site-01";
const TOKEN_ZERNIO = "token-da-rota-de-canal-zernio-01";

const SESSOES: Array<Record<string, unknown>> = [
  {
    id: "f5000000-0000-4000-8000-0000000000a1",
    organization_id: ORG,
    provider: "waha",
    waha_session_name: "default",
    webhook_path_token: TOKEN_WAHA,
    webhook_secret_encrypted: null,
    status: "WORKING",
    is_warmup_complete: true,
    warmup_started_at: null,
    archived_at: null,
  },
  {
    id: "f5000000-0000-4000-8000-0000000000a2",
    organization_id: ORG,
    provider: "site",
    waha_session_name: null,
    webhook_path_token: TOKEN_SITE,
    webhook_secret_encrypted: null,
    status: "WORKING",
    is_warmup_complete: true,
    warmup_started_at: null,
    archived_at: null,
  },
  {
    id: "f5000000-0000-4000-8000-0000000000a3",
    organization_id: ORG,
    provider: "zernio",
    waha_session_name: null,
    webhook_path_token: TOKEN_ZERNIO,
    webhook_secret_encrypted: null,
    status: "WORKING",
    is_warmup_complete: true,
    warmup_started_at: null,
    archived_at: null,
  },
];

const inserts: Array<{ tabela: string; valores: Record<string, unknown> }> = [];

function consultaSobre(linhas: Array<Record<string, unknown>>) {
  const filtros: Array<(l: Record<string, unknown>) => boolean> = [];
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.eq = (col: string, v: unknown) => {
    filtros.push((l) => l[col] === v);
    return q;
  };
  q.is = (col: string, v: unknown) => {
    filtros.push((l) => (l[col] ?? null) === v);
    return q;
  };
  q.maybeSingle = async () => {
    const achadas = linhas.filter((l) => filtros.every((f) => f(l)));
    if (achadas.length > 1) return { data: null, error: { message: "mais de uma linha" } };
    return { data: achadas[0] ?? null, error: null };
  };
  return q;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => ({
      select: () => consultaSobre(tabela === "channel_sessions" ? SESSOES : []),
      insert: (valores: Record<string, unknown>) => {
        inserts.push({ tabela, valores });
        const r = { data: { id: "f5000000-0000-4000-8000-0000000000b1" }, error: null };
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.maybeSingle = async () => r;
        q.single = async () => r;
        q.then = (ok: (x: unknown) => unknown) => Promise.resolve(r).then(ok);
        return q;
      },
    }),
    rpc: async () => ({ data: null, error: null }),
  }),
}));

vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/instalacao/comportamento-servidor", () => ({
  carregarComportamentoDaInstalacao: async () => undefined,
}));
vi.mock("@/lib/waha/webhook-auth", () => ({
  authenticateWahaWebhook: () => ({ ok: true, signatureVerified: false }),
}));

const despachos: Array<{ sessao: string }> = [];
vi.mock("@/lib/waha/desfecho-do-webhook", () => ({
  REENTREGA_EM_SEGUNDOS: 30,
  processarEventoWaha: async (_admin: unknown, sessao: { id: string }) => {
    despachos.push({ sessao: sessao.id });
    return "ok";
  },
}));

import { POST } from "@/app/api/v1/webhooks/waha/[token]/route";
import { limparMemoriaDeSessoes } from "@/lib/waha/sessao-do-webhook";

const EVENTO = {
  event: "message",
  session: "default",
  payload: { id: "wamid.F5-0001", from: "5531900000000@c.us", body: "oi", fromMe: false },
};

function postar(token: string) {
  const req = {
    text: async () => JSON.stringify(EVENTO),
    headers: new Headers({ "content-type": "application/json" }),
  } as never;
  return POST(req, { params: Promise.resolve({ token }) });
}

beforeEach(() => {
  inserts.length = 0;
  despachos.length = 0;
  limparMemoriaDeSessoes();
});

describe("webhook do WAHA por token: só sessão do WAHA", () => {
  it("a chave pública do chat do site responde como token desconhecido e nada entra", async () => {
    const res = await postar(TOKEN_SITE);
    expect(res.status).toBe(404);
    expect(despachos).toEqual([]);
    expect(inserts.filter((i) => i.tabela === "webhook_events_log")).toEqual([]);
  });

  it("o token de uma sessão do Zernio também não entra por esta rota", async () => {
    const res = await postar(TOKEN_ZERNIO);
    expect(res.status).toBe(404);
    expect(despachos).toEqual([]);
  });

  it("controle: o token de uma sessão do WAHA segue entrando", async () => {
    const res = await postar(TOKEN_WAHA);
    expect(res.status).toBe(200);
    expect(despachos).toEqual([{ sessao: "f5000000-0000-4000-8000-0000000000a1" }]);
    const arquivo = inserts.find((i) => i.tabela === "webhook_events_log");
    expect(arquivo?.valores.channel_session_id).toBe("f5000000-0000-4000-8000-0000000000a1");
  });
});
