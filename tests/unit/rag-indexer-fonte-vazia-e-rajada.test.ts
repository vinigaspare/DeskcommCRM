import { beforeEach, describe, expect, it, vi } from "vitest";
import { processRagIndexer } from "@/workers/rag-indexer";
import { createAdminClient } from "@/lib/supabase/admin";
import { embedTexts } from "@/lib/ai/embed";
import { resolverChaveDeEmbedding } from "@/lib/ai/embeddings/chave";
import { acquireDebounce } from "@/lib/ai/rag/debounce";
import { createKnowledgeVersion } from "@/lib/ai/rag/version";
import { extrairTextoDoArquivo } from "@/lib/ai/rag/ingest/documento";

/**
 * Lote 6: o material que alguém esvaziou sai do acervo, e a edição que chega
 * durante uma indexação não se perde.
 *
 * - FAQ sem nenhuma pergunta: a fonte perde a versão ativa (é o que a busca
 *   lê) e fica `success` com zero trechos. Antes ela ficava com a versão antiga
 *   ativa e o agente seguia respondendo o que tinha sido apagado.
 * - Documento sem texto continua sendo pulado: é falha de extração, não
 *   decisão de quem editou.
 * - O evento que encontra a trava da indexação em curso volta depois da
 *   janela, em vez de ser dado como consumido.
 */

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/ai/embed", () => ({
  embedTexts: vi.fn(),
  SemChaveDeEmbeddingError: class SemChaveDeEmbeddingError extends Error {},
}));
vi.mock("@/lib/ai/embeddings/chave", () => ({
  resolverChaveDeEmbedding: vi.fn(),
  FamiliaDaBaseIlegivelError: class FamiliaDaBaseIlegivelError extends Error {},
  modeloDeEmbedding: () => "openai/text-embedding-3-small",
}));
vi.mock("@/lib/ai/rag/debounce", () => ({ acquireDebounce: vi.fn() }));
vi.mock("@/lib/ai/rag/ingest/documento", () => ({
  extrairTextoDoArquivo: vi.fn(),
  ErroDeExtracao: class ErroDeExtracao extends Error {},
}));
vi.mock("@/lib/ai/rag/version", () => ({
  createKnowledgeVersion: vi.fn(),
  markVersionReady: vi.fn(),
  markVersionFailed: vi.fn(),
  activateVersion: vi.fn(),
}));

const ORG = "fb620000-0000-4000-8000-000000000241";
const FONTE = "fb620000-0000-4000-8000-000000000242";
const EVENTO = {
  id: "fb620000-0000-4000-8000-000000000243",
  organization_id: ORG,
  event_type: "knowledge_source.updated",
  entity_kind: "ai_knowledge_source",
  entity_id: FONTE,
  payload: { knowledge_source_id: FONTE },
  metadata: {},
  created_at: new Date().toISOString(),
};

let fonte: Record<string, unknown>;
let faq: Array<{ question: string; answer: string }>;
let carimbos: Array<Record<string, unknown>>;

beforeEach(() => {
  vi.clearAllMocks();
  carimbos = [];
  faq = [];
  fonte = {
    id: FONTE,
    organization_id: ORG,
    agent_id: null,
    source_type: "faq",
    name: "FAQ da loja",
    status: "ready",
    is_active: true,
    source_metadata: { blob_path: `${ORG}/doc.pdf`, ext: "pdf" },
    content_hash: "hash-antigo",
    last_index_status: "success",
    active_kb_version_id: "fb620000-0000-4000-8000-000000000244",
  };
  vi.mocked(createAdminClient).mockReturnValue({
    from: (tabela: string) => {
      const leitura = (dado: () => unknown) => {
        const cadeia = {
          select: () => cadeia,
          eq: () => cadeia,
          order: () => Promise.resolve({ data: dado(), error: null }),
          maybeSingle: () => Promise.resolve({ data: dado(), error: null }),
        };
        return cadeia;
      };
      if (tabela === "ai_knowledge_sources") {
        return {
          ...leitura(() => fonte),
          update: (campos: Record<string, unknown>) => {
            carimbos.push(campos);
            const escrita = { eq: () => escrita, then: (ok: (v: unknown) => void) => ok({ error: null }) };
            return escrita;
          },
        };
      }
      if (tabela === "ai_faq_items") return leitura(() => faq);
      if (tabela === "agent_inbox_items") return { insert: () => Promise.resolve({ error: null }) };
      throw new Error(`tabela não dublada no teste: ${tabela}`);
    },
  } as never);
  vi.mocked(acquireDebounce).mockResolvedValue(true as never);
  vi.mocked(resolverChaveDeEmbedding).mockResolvedValue({ origem: "org" } as never);
  vi.mocked(embedTexts).mockResolvedValue({ embeddings: [[0.1, 0.2]] } as never);
});

describe("fonte que ficou vazia", () => {
  it("FAQ sem perguntas: tira a versão ativa e marca sucesso com zero trechos", async () => {
    const r = await processRagIndexer(EVENTO as never);
    expect(r).toMatchObject({ status: "ok" });
    expect(carimbos).toContainEqual({ active_kb_version_id: null, chunks_count: 0 });
    expect(carimbos.at(-1)).toMatchObject({ last_index_status: "success", chunks_count: 0 });
    expect(createKnowledgeVersion).not.toHaveBeenCalled();
  });

  it("documento sem texto continua pulado e a versão ativa fica", async () => {
    fonte = { ...fonte, source_type: "documento" };
    vi.mocked(extrairTextoDoArquivo).mockResolvedValue({ texto: "", extensao: "pdf" } as never);
    const r = await processRagIndexer(EVENTO as never);
    expect(r).toMatchObject({ status: "skipped", detail: "sem_conteudo_para_indexar" });
    expect(carimbos.some((c) => "active_kb_version_id" in c)).toBe(false);
  });
});

describe("edição que chega durante a indexação", () => {
  it("o evento que encontra a trava volta depois da janela, não é consumido", async () => {
    vi.mocked(acquireDebounce).mockResolvedValue(false as never);
    const antes = Date.now();
    const r = await processRagIndexer(EVENTO as never);
    expect(r.status).toBe("retry");
    expect(r.detail).toBe("debounced");
    const volta = Date.parse(r.retry_at!);
    expect(volta).toBeGreaterThanOrEqual(antes + 30_000);
    expect(volta).toBeLessThan(antes + 120_000);
  });
});
