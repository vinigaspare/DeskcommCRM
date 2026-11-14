// @vitest-environment node
/**
 * Lote 7: trecho de conversa entra no acervo PENDENTE e espera a gestão.
 *
 * O anonimizador não reconhece todo nome, e o trecho de conversa é lido pela IA
 * ao atender outros clientes. Desde a migration 9974 o lote grava o trecho
 * `pending` (a busca só lê `approved`), acrescenta na versão ativa da fonte em
 * vez de trocá-la a cada rodada (senão o aprovado de ontem sumiria hoje), pula o
 * hash que a gestão já descartou naquela conversa, e para de gravar quando a
 * fila chega ao teto, sem consumir as conversas que ficaram para depois.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Revisao from "@/lib/ai/rag/revisao";

const deps = vi.hoisted(() => ({
  banco: { atual: null as unknown },
  embedText: vi.fn(),
  criarVersao: vi.fn(),
  ativar: vi.fn(),
  marcarPronta: vi.fn(),
  marcarFalha: vi.fn(),
  situacao: vi.fn(),
  avisar: vi.fn(),
  acrescentar: vi.fn(),
  registrar: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => deps.banco.atual }));
vi.mock("@/lib/ai/embed", () => ({ embedText: deps.embedText }));
vi.mock("@/lib/ai/embeddings/chave", () => ({
  resolverChaveDeEmbedding: async () => ({ provedor: "openai" }),
  modeloDeEmbedding: () => "text-embedding-3-small",
}));
vi.mock("@/lib/ai/rag/version", () => ({
  createKnowledgeVersion: deps.criarVersao,
  markVersionReady: deps.marcarPronta,
  activateVersion: deps.ativar,
  markVersionFailed: deps.marcarFalha,
}));
vi.mock("@/lib/legal/perfil-do-pais", () => ({
  perfilDaOrganizacao: async () => ({ codigo: "BR" }),
}));
vi.mock("@/lib/ai/anonymize", () => ({
  anonymize: (texto: string) => ({ anonymized: texto, hits: [] }),
  detectResidualPii: () => null,
  padroesDaIngestao: () => ({}),
}));
vi.mock("@/lib/ai/rag/revisao", async (importOriginal) => ({
  ...(await importOriginal<typeof Revisao>()),
  situacaoDaFila: deps.situacao,
  avisarSobreAFila: deps.avisar,
  versaoParaAcrescentar: deps.acrescentar,
  registrarLeitura: deps.registrar,
}));

import { computeContentHash } from "@/lib/ai/rag/chunker";
import { ingestConversationsBatch } from "@/lib/ai/rag/ingest/conversations";
import { LIMITE_DE_TRECHOS_PENDENTES } from "@/lib/ai/rag/revisao";

const ORG = "fb730000-0000-4000-8000-000000000001";
const AGENTE = "fb730000-0000-4000-8000-000000000002";

type Linha = Record<string, unknown>;

const TRANSCRICAO = "Cliente: Oi, queria saber do pedido\nAtendente: Claro, já confiro";

function criarBanco(conversas: Linha[]) {
  const estado = {
    conversas: conversas.map((c) => ({ ...c })),
    chunks: [] as Linha[],
  };
  const mensagens = conversas.flatMap((c) => [
    {
      conversation_id: c.id,
      organization_id: ORG,
      body: "Oi, queria saber do pedido",
      direction: "inbound",
      sent_at: "2026-11-10T10:00:00Z",
    },
    {
      conversation_id: c.id,
      organization_id: ORG,
      body: "Claro, já confiro",
      direction: "outbound",
      sent_at: "2026-11-10T10:01:00Z",
    },
  ]);
  type Pred = (l: Linha) => boolean;
  const termo = (expr: string): Pred => {
    const [col = "", op = "", valor = ""] = expr.split(".");
    if (op === "gt") return (l) => l[col] != null && String(l[col]) > valor;
    throw new Error(`op não suportada: ${op}`);
  };
  class Cadeia {
    ops: Pred[] = [];
    payload: Linha | null = null;
    constructor(private tabela: string) {}
    eq(c: string, v: unknown) {
      this.ops.push((l) => l[c] === v);
      return this;
    }
    is(c: string, v: unknown) {
      this.ops.push((l) => (l[c] ?? null) === v);
      return this;
    }
    in(c: string, vs: unknown[]) {
      this.ops.push((l) => vs.includes(l[c]));
      return this;
    }
    or(expr: string) {
      const ts = expr.split(",").map(termo);
      this.ops.push((l) => ts.some((t) => t(l)));
      return this;
    }
    order() {
      return this;
    }
    limit() {
      return this;
    }
    select() {
      return this;
    }
    update(p: Linha) {
      this.payload = p;
      return this;
    }
    private base(): Linha[] {
      if (this.tabela === "conversations") return estado.conversas;
      if (this.tabela === "contacts") return [];
      if (this.tabela === "messages") return mensagens;
      if (this.tabela === "ai_knowledge_sources")
        return [{ id: "fonte-1", organization_id: ORG, source_type: "conversas", is_active: true }];
      return [];
    }
    private linhas() {
      return this.base().filter((l) => this.ops.every((f) => f(l)));
    }
    maybeSingle() {
      const casadas = this.linhas();
      if (this.payload) for (const l of casadas) Object.assign(l, this.payload);
      return { data: casadas[0] ?? null, error: null };
    }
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
            return { error: null };
          },
        };
      }
      return new Cadeia(tabela);
    },
    rpc: async () => ({ data: 0, error: null }),
  };
  return { admin, estado };
}

const conversa = (id: string, extra: Linha = {}): Linha => ({
  id,
  organization_id: ORG,
  contact_id: `contato-${id}`,
  usable_for_rag: true,
  status: "resolved",
  rag_review_status: null,
  rag_trechos_descartados: [],
  usable_for_rag_marked_at: new Date().toISOString(),
  status_changed_at: new Date().toISOString(),
  ...extra,
});

const rodar = () =>
  ingestConversationsBatch({
    organizationId: ORG,
    agentId: AGENTE,
    sinceTs: new Date(Date.now() - 86_400_000),
  });

beforeEach(() => {
  for (const f of [
    deps.embedText,
    deps.criarVersao,
    deps.ativar,
    deps.marcarPronta,
    deps.marcarFalha,
    deps.situacao,
    deps.avisar,
    deps.acrescentar,
    deps.registrar,
  ]) {
    f.mockReset();
  }
  deps.embedText.mockImplementation(async () => ({ embedding: [0.1, 0.2] }));
  deps.criarVersao.mockImplementation(async () => ({ versionId: "versao-nova", versionNumber: 1 }));
  deps.situacao.mockImplementation(async () => ({ pendentes: 0, maisAntigoEm: null }));
  deps.acrescentar.mockImplementation(async () => null);
});

describe("trecho de conversa entra pendente", () => {
  it("o trecho gravado nasce review_status='pending'", async () => {
    const { admin, estado } = criarBanco([conversa("c1")]);
    deps.banco.atual = admin;
    const r = await rodar();
    expect(r.processed).toBe(1);
    expect(estado.chunks).toHaveLength(1);
    expect(estado.chunks[0]!.review_status).toBe("pending");
    expect(estado.conversas[0]!.rag_review_status).toBe("ingested");
  });

  it("acrescenta na versão ativa da fonte, sem trocar a versão nem tirar o que já estava", async () => {
    const { admin, estado } = criarBanco([conversa("c1")]);
    deps.banco.atual = admin;
    deps.acrescentar.mockImplementation(async () => ({
      versionId: "versao-ativa",
      proximaPosicao: 7,
      totalAtual: 7,
    }));
    await rodar();
    expect(deps.criarVersao).not.toHaveBeenCalled();
    expect(deps.ativar).not.toHaveBeenCalled();
    expect(estado.chunks[0]).toMatchObject({ kb_version_id: "versao-ativa", position: 7 });
    expect(deps.marcarPronta).toHaveBeenCalledWith("versao-ativa", ORG, 8);
  });

  it("sem versão ativa compatível, cria e ativa uma nova como antes", async () => {
    const { admin } = criarBanco([conversa("c1")]);
    deps.banco.atual = admin;
    await rodar();
    expect(deps.criarVersao).toHaveBeenCalledTimes(1);
    expect(deps.ativar).toHaveBeenCalledWith({
      organizationId: ORG,
      knowledgeSourceId: "fonte-1",
      versionId: "versao-nova",
    });
  });
});

describe("descartado não volta", () => {
  it("o hash descartado na conversa não é embedado nem gravado, e a conversa sai da fila", async () => {
    const hash = computeContentHash(TRANSCRICAO);
    const { admin, estado } = criarBanco([conversa("c1", { rag_trechos_descartados: [hash] })]);
    deps.banco.atual = admin;
    const r = await rodar();
    expect(deps.embedText).not.toHaveBeenCalled();
    expect(estado.chunks).toEqual([]);
    expect(r.processed).toBe(0);
    expect(estado.conversas[0]!.rag_review_status).toBe("ingested");
  });

  it("controle: um hash de outro texto não impede a gravação", async () => {
    const { admin, estado } = criarBanco([
      conversa("c1", { rag_trechos_descartados: ["outro-hash"] }),
    ]);
    deps.banco.atual = admin;
    await rodar();
    expect(estado.chunks).toHaveLength(1);
  });
});

describe("a fila de revisão tem teto e não perde conversa", () => {
  it("com a fila cheia, nada é gravado, nenhuma conversa é consumida e a janela não anda", async () => {
    const { admin, estado } = criarBanco([conversa("c1")]);
    deps.banco.atual = admin;
    deps.situacao.mockImplementation(async () => ({
      pendentes: LIMITE_DE_TRECHOS_PENDENTES,
      maisAntigoEm: "2026-11-01T00:00:00Z",
    }));
    const r = await rodar();
    expect(r.pausadoPelaRevisao).toBe(true);
    expect(estado.chunks).toEqual([]);
    expect(estado.conversas[0]!.rag_review_status).toBeNull();
    expect(deps.registrar).not.toHaveBeenCalled();
    expect(deps.avisar).toHaveBeenCalledWith(admin, ORG, "fonte-1", {
      pendentes: LIMITE_DE_TRECHOS_PENDENTES,
      maisAntigoEm: "2026-11-01T00:00:00Z",
    });
  });

  it("a fila chega ao teto no meio: o resto fica sem ser consumido e a janela não anda", async () => {
    const { admin, estado } = criarBanco([conversa("c1"), conversa("c2")]);
    deps.banco.atual = admin;
    deps.situacao.mockImplementation(async () => ({
      pendentes: LIMITE_DE_TRECHOS_PENDENTES - 1,
      maisAntigoEm: null,
    }));
    const r = await rodar();
    expect(r.pausadoPelaRevisao).toBe(true);
    expect(estado.chunks).toHaveLength(1);
    expect(estado.conversas.map((c) => c.rag_review_status)).toEqual(["ingested", null]);
    expect(deps.registrar).not.toHaveBeenCalled();
  });

  it("controle: rodada que leu tudo sem a fila parar grava até onde leu", async () => {
    const { admin } = criarBanco([conversa("c1")]);
    deps.banco.atual = admin;
    await rodar();
    expect(deps.registrar).toHaveBeenCalledTimes(1);
  });
});
