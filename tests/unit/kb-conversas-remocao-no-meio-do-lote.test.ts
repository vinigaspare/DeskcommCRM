// @vitest-environment node
/**
 * Lote 6: a conversa removida do acervo NO MEIO do lote não volta para ele.
 *
 * O lote escolhe as conversas no começo e embeda uma a uma. Se, nesse meio
 * tempo, alguém desmarca a conversa (a rota tira os trechos e zera
 * `rag_review_status`) ou marca o contato como pessoal, os trechos não podem
 * ser gravados depois disso, e a conversa não pode ficar `ingested`. Se a
 * remoção chega entre a gravação e a marca, o que foi gravado sai pela mesma
 * função da rota. Contato anonimizado nem entra no lote.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Revisao from "@/lib/ai/rag/revisao";

const deps = vi.hoisted(() => ({
  banco: { atual: null as unknown },
  embedText: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => deps.banco.atual }));
vi.mock("@/lib/ai/embed", () => ({ embedText: deps.embedText }));
vi.mock("@/lib/ai/embeddings/chave", () => ({
  resolverChaveDeEmbedding: async () => ({ provedor: "openai" }),
  modeloDeEmbedding: () => "text-embedding-3-small",
}));
vi.mock("@/lib/ai/rag/version", () => ({
  createKnowledgeVersion: async () => ({ versionId: "versao-1" }),
  markVersionReady: async () => undefined,
  activateVersion: async () => undefined,
  markVersionFailed: async () => undefined,
}));
vi.mock("@/lib/legal/perfil-do-pais", () => ({ perfilDaOrganizacao: async () => ({ codigo: "BR" }) }));
vi.mock("@/lib/ai/anonymize", () => ({
  anonymize: (texto: string) => ({ anonymized: texto, hits: [] }),
  detectResidualPii: () => null,
  padroesDaIngestao: () => ({}),
}));

// A fila de revisão (migration 9974) tem teste próprio
// (`tests/unit/kb-conversas-revisao-antes-de-entrar.test.ts`); aqui ela está
// vazia e o lote cria versão nova, como antes dela.
vi.mock("@/lib/ai/rag/revisao", async (importOriginal) => ({
  ...(await importOriginal<typeof Revisao>()),
  situacaoDaFila: async () => ({ pendentes: 0, maisAntigoEm: null }),
  avisarSobreAFila: async () => undefined,
  versaoParaAcrescentar: async () => null,
  registrarLeitura: async () => undefined,
}));

import { ingestConversationsBatch } from "@/lib/ai/rag/ingest/conversations";

const ORG = "fb620000-0000-4000-8000-000000000023";
const AGENTE = "fb620000-0000-4000-8000-000000000024";

type Linha = Record<string, unknown>;

function criarBanco(conversas: Linha[], contatos: Linha[], ganchos: { aoGravarTrecho?: () => void } = {}) {
  const estado = {
    conversas: conversas.map((c) => ({ ...c })),
    contatos: contatos.map((c) => ({ ...c })),
    chunks: [] as Linha[],
    remocoes: [] as Linha[],
  };
  const mensagens = conversas.flatMap((c) => [
    { conversation_id: c.id, organization_id: ORG, body: "Oi, queria saber do pedido", direction: "inbound", sent_at: "2026-11-10T10:00:00Z" },
    { conversation_id: c.id, organization_id: ORG, body: "Claro, já confiro", direction: "outbound", sent_at: "2026-11-10T10:01:00Z" },
  ]);
  type Pred = (l: Linha) => boolean;
  const termo = (expr: string): Pred => {
    const [col = "", op = "", valor = ""] = expr.split(".");
    if (op === "eq") return (l) => String(l[col]) === valor;
    if (op === "gt") return (l) => l[col] != null && String(l[col]) > valor;
    throw new Error(`op não suportada: ${op}`);
  };
  class Cadeia {
    ops: Pred[] = [];
    payload: Linha | null = null;
    constructor(private tabela: string) {}
    eq(c: string, v: unknown) { this.ops.push((l) => l[c] === v); return this; }
    is(c: string, v: unknown) { this.ops.push((l) => (l[c] ?? null) === v); return this; }
    in(c: string, vs: unknown[]) { this.ops.push((l) => vs.includes(l[c])); return this; }
    or(expr: string) { const ts = expr.split(",").map(termo); this.ops.push((l) => ts.some((t) => t(l))); return this; }
    order() { return this; }
    limit() { return this; }
    select() { return this; }
    update(p: Linha) { this.payload = p; return this; }
    private base(): Linha[] {
      if (this.tabela === "conversations") return estado.conversas;
      if (this.tabela === "contacts") return estado.contatos;
      if (this.tabela === "messages") return mensagens;
      if (this.tabela === "ai_knowledge_sources") return [{ id: "fonte-1", organization_id: ORG, source_type: "conversas", is_active: true }];
      return [];
    }
    private linhas() { return this.base().filter((l) => this.ops.every((f) => f(l))); }
    maybeSingle() { return { data: this.linhas()[0] ?? null, error: null }; }
    then(ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) {
      const casadas = this.linhas();
      if (this.payload) for (const l of casadas) Object.assign(l, this.payload);
      return Promise.resolve({ data: casadas, error: null }).then(ok, erro);
    }
  }
  const admin = {
    from(tabela: string) {
      if (tabela === "ai_chunks") {
        return {
          upsert: async (p: Linha) => {
            estado.chunks.push(p);
            ganchos.aoGravarTrecho?.();
            return { error: null };
          },
        };
      }
      return new Cadeia(tabela);
    },
    rpc: async (nome: string, args: Linha) => {
      estado.remocoes.push({ nome, ...args });
      return { data: 1, error: null };
    },
  };
  return { admin, estado };
}

const conversa = (id: string, contato: string): Linha => ({
  id,
  organization_id: ORG,
  contact_id: contato,
  usable_for_rag: true,
  status: "resolved",
  rag_review_status: null,
  usable_for_rag_marked_at: new Date().toISOString(),
  status_changed_at: new Date().toISOString(),
});
const contato = (id: string, extra: Linha = {}): Linha => ({ id, organization_id: ORG, is_personal: false, is_anonymized: false, ...extra });

const rodar = () =>
  ingestConversationsBatch({ organizationId: ORG, agentId: AGENTE, sinceTs: new Date(Date.now() - 86_400_000) });

beforeEach(() => {
  deps.embedText.mockReset();
  deps.embedText.mockImplementation(async () => ({ embedding: [0.1, 0.2] }));
});

describe("remoção concorrente no lote de conversas", () => {
  it("controle: conversa intocada entra e fica ingested", async () => {
    const { admin, estado } = criarBanco([conversa("c1", "k1")], [contato("k1")]);
    deps.banco.atual = admin;
    const r = await rodar();
    expect(r.processed).toBe(1);
    expect(estado.conversas[0]!.rag_review_status).toBe("ingested");
    expect(estado.chunks).toHaveLength(1);
  });

  it("desmarcada durante o embed: nenhum trecho gravado, conversa fora do acervo", async () => {
    const { admin, estado } = criarBanco([conversa("c1", "k1")], [contato("k1")]);
    deps.banco.atual = admin;
    deps.embedText.mockImplementation(async () => {
      // O que a rota de desmarcar faz.
      Object.assign(estado.conversas[0]!, { usable_for_rag: false, rag_review_status: null });
      return { embedding: [0.1, 0.2] };
    });
    const r = await rodar();
    expect(r.processed).toBe(0);
    expect(estado.chunks).toEqual([]);
    expect(estado.conversas[0]!.rag_review_status).toBeNull();
  });

  it("contato marcado como pessoal durante o embed: nenhum trecho gravado", async () => {
    const { admin, estado } = criarBanco([conversa("c1", "k1")], [contato("k1")]);
    deps.banco.atual = admin;
    deps.embedText.mockImplementation(async () => {
      estado.contatos[0]!.is_personal = true;
      return { embedding: [0.1, 0.2] };
    });
    const r = await rodar();
    expect(r.processed).toBe(0);
    expect(estado.chunks).toEqual([]);
    expect(estado.conversas[0]!.rag_review_status).toBeNull();
  });

  it("desmarcada entre a gravação e a marca: a marca não vale e os trechos saem", async () => {
    const { admin, estado } = criarBanco([conversa("c1", "k1")], [contato("k1")], {
      aoGravarTrecho: () => Object.assign(estado.conversas[0]!, { usable_for_rag: false, rag_review_status: null }),
    });
    deps.banco.atual = admin;
    const r = await rodar();
    expect(r.processed).toBe(0);
    expect(estado.conversas[0]!.rag_review_status).toBeNull();
    expect(estado.remocoes).toEqual([{ nome: "fn_conversa_remove_trechos_do_rag", p_org: ORG, p_conversation: "c1" }]);
  });

  it("contato anonimizado não entra no lote", async () => {
    const { admin, estado } = criarBanco([conversa("c1", "k1")], [contato("k1", { is_anonymized: true })]);
    deps.banco.atual = admin;
    const r = await rodar();
    expect(r.processed).toBe(0);
    expect(estado.chunks).toEqual([]);
  });
});
