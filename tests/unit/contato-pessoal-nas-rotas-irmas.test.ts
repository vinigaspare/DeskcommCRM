// @vitest-environment node
/**
 * CONTATO PESSOAL FORA DA OPERAÇÃO NAS ROTAS IRMÃS DA CONVERSA (spec 21).
 *
 * A conversa e o histórico já respondiam 404 para contato pessoal, em todos os
 * papéis. As rotas irmãs (exportar em PDF, notas internas, copiloto, sugestões
 * de resposta, rascunho por integração e a mídia da mensagem) liam o mesmo
 * conteúdo sem perguntar pela marca. Decisão do dono: ninguém abre o conteúdo
 * de contato pessoal pela operação, por rota nenhuma.
 *
 * O dublê do banco devolve a conversa (a RLS da migration 9960 é medida no
 * invariante `tests/invariants/lote4-lgpd.test.ts`); o que se prova aqui é a
 * pergunta explícita da rota, que também vale quando o cliente é o de serviço
 * (o rascunho com token). Cada caso confere que o CONTEÚDO não foi lido, e um
 * controle confere que a conversa comum segue abrindo.
 */
import { NextRequest } from "next/server";

import type * as ExportaPdf from "@/lib/conversas/exporta-pdf";
import type * as RascunhoSugerido from "@/lib/inbox/rascunho-sugerido";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { ORG, USER } = vi.hoisted(() => ({
  ORG: "fa420000-0000-4000-8000-000000000001",
  USER: "fa420000-0000-4000-8000-000000000002",
}));
const CONVERSA = "fa420000-0000-4000-8000-000000000003";
const CONTATO = "fa420000-0000-4000-8000-000000000004";
const MENSAGEM = "fa420000-0000-4000-8000-000000000005";

const h = vi.hoisted(() => {
  const db: Record<string, Record<string, unknown>[]> = {};
  const lidas: string[] = [];
  const assinar = vi.fn();

  function consulta(tabela: string) {
    lidas.push(tabela);
    const filtros: ((l: Record<string, unknown>) => boolean)[] = [];
    const linhas = () => (db[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
    const primeira = async () => ({ data: linhas()[0] ?? null, error: null });
    const b: Record<string, unknown> = {
      select: () => b,
      order: () => b,
      limit: () => b,
      not: () => b,
      is: () => b,
      eq: (coluna: string, valor: unknown) => {
        filtros.push((l) => l[coluna] === valor);
        return b;
      },
      in: (coluna: string, valores: unknown[]) => {
        filtros.push((l) => valores.includes(l[coluna]));
        return b;
      },
      insert: () => b,
      maybeSingle: primeira,
      single: primeira,
      then: (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve({ data: linhas(), error: null }).then(ok, falha),
    };
    return b;
  }

  const cliente = {
    from: consulta,
    rpc: vi.fn(async () => ({ data: null, error: null })),
    auth: { getUser: async () => ({ data: { user: { id: "fa420000-0000-4000-8000-000000000002" } }, error: null }) },
  };

  return { db, lidas, assinar, cliente };
});

const autorizado = vi.hoisted(() => ({
  ok: true,
  user: { id: "fa420000-0000-4000-8000-000000000002", idioma: "pt-BR", full_name: "Operadora", email: "op@exemplo.test" },
  org: { orgId: "fa420000-0000-4000-8000-000000000001", name: "Org", role: "admin" },
}));

vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => autorizado),
  orgAtivaDaApi: vi.fn(async () => ({ ok: true, org: { orgId: ORG, role: "admin" } })),
}));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: vi.fn(async () => ({ id: USER, idioma: "pt-BR" })),
}));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, limit: 10, count: 1 })),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => h.cliente) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: h.cliente.from,
    rpc: h.cliente.rpc,
    storage: { from: () => ({ createSignedUrl: h.assinar, download: h.assinar }) },
  }),
}));
vi.mock("@/lib/agent-engine/db/request-pool", () => ({ getRequestPool: vi.fn(() => ({})) }));
vi.mock("@/lib/agent-engine/agent/request-deps", () => ({ requestTurnDeps: vi.fn(() => ({})) }));
vi.mock("@/lib/agent-engine/agent/reply-drafts", () => ({ generateReplyDraft: vi.fn() }));
vi.mock("@/lib/agent-engine/agent/sugestoes-da-conversa", () => ({
  listarSugestoesDaConversa: vi.fn(async () => []),
}));
vi.mock("@/lib/api/auth-dual", () => ({
  resolveAuthDual: vi.fn(async () => ({
    ok: true,
    supabase: h.cliente,
    organizationId: ORG,
    actor: { type: "api_token", id: "token" },
    apiTokenId: "fa420000-0000-4000-8000-000000000009",
    idioma: null,
  })),
  tetoDeEscritaDoToken: vi.fn(async () => null),
}));
vi.mock("@/lib/inbox/rascunho-sugerido", async (importOriginal) => ({
  ...(await importOriginal<typeof RascunhoSugerido>()),
  criarRascunho: vi.fn(),
}));
vi.mock("@/lib/conversas/exporta-pdf", async (importOriginal) => ({
  ...(await importOriginal<typeof ExportaPdf>()),
  montarPdfDaConversa: vi.fn(async () => ({ ok: true, buffer: Buffer.from("pdf"), nomeDoArquivo: "c.pdf" })),
}));

import { generateReplyDraft } from "@/lib/agent-engine/agent/reply-drafts";
import { listarSugestoesDaConversa } from "@/lib/agent-engine/agent/sugestoes-da-conversa";
import { criarRascunho } from "@/lib/inbox/rascunho-sugerido";

import { GET as copiloto } from "@/app/api/v1/conversations/[id]/copiloto/route";
import { GET as sugestoes, POST as sugerir } from "@/app/api/v1/conversations/[id]/draft-reply/route";
import { POST as rascunho } from "@/app/api/v1/conversations/[id]/drafts/route";
import { GET as exportar } from "@/app/api/v1/conversations/[id]/export/route";
import { GET as listarNotas, POST as criarNota } from "@/app/api/v1/conversations/[id]/notes/route";
import { GET as midia } from "@/app/api/v1/messages/[id]/media/route";

const ctx = { params: Promise.resolve({ id: CONVERSA }) };
const pedido = (url: string, init?: { method?: string; body?: string }) =>
  new NextRequest(`http://localhost${url}`, {
    method: init?.method ?? "GET",
    body: init?.body,
    headers: init?.body ? { "content-type": "application/json" } : undefined,
  });

function semear(pessoal: boolean) {
  for (const k of Object.keys(h.db)) delete h.db[k];
  h.lidas.length = 0;
  h.db.conversations = [
    { id: CONVERSA, organization_id: ORG, contact_id: CONTATO, channel_session_id: "sessao", channel: "whatsapp", status: "open" },
  ];
  h.db.contacts = [{ id: CONTATO, organization_id: ORG, is_personal: pessoal, name: "Fulana" }];
  h.db.messages = [
    {
      id: MENSAGEM,
      organization_id: ORG,
      conversation_id: CONVERSA,
      body: "conteúdo privado",
      media_storage_path: `${ORG}/${CONVERSA}/foto.jpg`,
      media_mime: "image/jpeg",
      metadata: {},
    },
  ];
  h.db.conversation_notes = [{ id: "nota", organization_id: ORG, conversation_id: CONVERSA, body: "nota privada" }];
  h.db.lead_checkpoints = [
    { organization_id: ORG, conversation_id: CONVERSA, rolling_summary: "resumo", next_action: "passo", created_at: "2026-11-11T00:00:00Z" },
  ];
}

beforeEach(() => {
  vi.clearAllMocks();
  h.assinar.mockResolvedValue({ data: { signedUrl: "https://storage.local/assinado" }, error: null });
});

async function codigo(res: Response): Promise<string | undefined> {
  const corpo = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
  return corpo?.error?.code;
}

describe("contato pessoal: as rotas irmãs da conversa respondem 404 sem ler o conteúdo", () => {
  beforeEach(() => semear(true));

  it("exportar em PDF não lê as mensagens", async () => {
    const res = await exportar(pedido(`/api/v1/conversations/${CONVERSA}/export?formato=pdf`), ctx);
    expect(res.status).toBe(404);
    expect(await codigo(res)).toBe("not_found");
    expect(h.lidas).not.toContain("messages");
  });

  it("listar notas internas não lê as notas", async () => {
    const res = await listarNotas(pedido(`/api/v1/conversations/${CONVERSA}/notes`), ctx);
    expect(res.status).toBe(404);
    expect(h.lidas).not.toContain("conversation_notes");
  });

  it("criar nota interna não grava na conversa do contato pessoal", async () => {
    const res = await criarNota(
      pedido(`/api/v1/conversations/${CONVERSA}/notes`, { method: "POST", body: JSON.stringify({ body: "oi" }) }),
      ctx,
    );
    expect(res.status).toBe(404);
    expect(h.lidas).not.toContain("conversation_notes");
  });

  it("o copiloto não lê o resumo do agente", async () => {
    const res = await copiloto(pedido(`/api/v1/conversations/${CONVERSA}/copiloto`), ctx);
    expect(res.status).toBe(404);
    expect(h.lidas).not.toContain("lead_checkpoints");
  });

  it("as sugestões de resposta não são listadas nem geradas", async () => {
    const lista = await sugestoes(pedido(`/api/v1/conversations/${CONVERSA}/draft-reply`), ctx);
    expect(lista?.status).toBe(404);
    const nova = await sugerir(pedido(`/api/v1/conversations/${CONVERSA}/draft-reply`, { method: "POST" }), ctx);
    expect(nova?.status).toBe(404);
    expect(listarSugestoesDaConversa).not.toHaveBeenCalled();
    expect(generateReplyDraft).not.toHaveBeenCalled();
  });

  it("o rascunho por integração (token, cliente de serviço) não é criado", async () => {
    const res = await rascunho(
      pedido(`/api/v1/conversations/${CONVERSA}/drafts`, { method: "POST", body: JSON.stringify({ texto: "olá" }) }),
      ctx,
    );
    expect(res.status).toBe(404);
    expect(criarRascunho).not.toHaveBeenCalled();
  });

  it("a mídia da mensagem não é assinada", async () => {
    const res = await midia(pedido(`/api/v1/messages/${MENSAGEM}/media`), { params: Promise.resolve({ id: MENSAGEM }) });
    expect(res.status).toBe(404);
    expect(h.assinar).not.toHaveBeenCalled();
  });
});

describe("CONTROLE: a conversa de contato comum segue abrindo", () => {
  beforeEach(() => semear(false));

  it("o copiloto lê o resumo", async () => {
    const res = await copiloto(pedido(`/api/v1/conversations/${CONVERSA}/copiloto`), ctx);
    expect(res.status).toBe(200);
    expect(h.lidas).toContain("lead_checkpoints");
  });

  it("a mídia da mensagem é assinada", async () => {
    const res = await midia(pedido(`/api/v1/messages/${MENSAGEM}/media`), { params: Promise.resolve({ id: MENSAGEM }) });
    expect(res.status).toBe(302);
    expect(h.assinar).toHaveBeenCalledTimes(1);
  });

  it("as notas são listadas", async () => {
    const res = await listarNotas(pedido(`/api/v1/conversations/${CONVERSA}/notes`), ctx);
    expect(res.status).toBe(200);
    expect(h.lidas).toContain("conversation_notes");
  });
});
