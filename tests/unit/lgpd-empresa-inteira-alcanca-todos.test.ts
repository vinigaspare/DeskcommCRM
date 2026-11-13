// @vitest-environment node
/**
 * Lote 6: anonimizar a empresa inteira alcança TODOS os contatos.
 *
 * O lote antigo paginava por deslocamento sobre `is_anonymized = false`: cada
 * página anonimizada saía do filtro, e a página seguinte começava cem linhas à
 * frente do que restava. Com 250 contatos sobravam 50, e o pedido terminava
 * `completed`. Aqui o banco falso reproduz a semântica de `range`, `gt`,
 * `order` e `limit` do PostgREST sobre uma lista que muda a cada contato, e o
 * worker real roda por cima. A entrada fecha antes do primeiro contato.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EventRow } from "@/lib/event-log/dispatcher";

const ORG = "fb620000-0000-4000-8000-000000000141";
const PEDIDO = "fb620000-0000-4000-8000-000000000142";

const h = vi.hoisted(() => {
  const estado = {
    contatos: [] as Array<{ id: string; organization_id: string; is_anonymized: boolean }>,
    passos: [] as string[],
    pedido: {} as Record<string, unknown>,
  };
  type Linha = Record<string, unknown>;
  function consulta(tabela: string) {
    const preds: Array<(l: Linha) => boolean> = [];
    let ordem: string | null = null;
    let inicio = 0;
    let fim = Infinity;
    let patch: Linha | null = null;
    const base = (): Linha[] => (tabela === "contacts" ? (estado.contatos as Linha[]) : []);
    const linhas = () => {
      let r = base().filter((l) => preds.every((p) => p(l)));
      if (ordem) r = [...r].sort((a, b) => String(a[ordem!]).localeCompare(String(b[ordem!])));
      return r.slice(inicio, fim === Infinity ? undefined : fim + 1);
    };
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (c: string, v: unknown) => (preds.push((l) => l[c] === v), b),
      gt: (c: string, v: unknown) => (preds.push((l) => String(l[c]) > String(v)), b),
      is: () => b,
      in: () => b,
      order: (c: string) => ((ordem = c), b),
      limit: (n: number) => ((fim = inicio + n - 1), b),
      range: (de: number, ate: number) => ((inicio = de), (fim = ate), b),
      update: (p: Linha) => ((patch = p), b),
      insert: () => b,
      maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => {
        if (patch && tabela === "lgpd_requests") estado.pedido = { ...estado.pedido, ...patch };
        return Promise.resolve({ data: patch ? null : linhas(), error: null }).then(ok, erro);
      },
    };
    return b;
  }
  return { estado, consulta };
});

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: h.consulta, rpc: async () => ({ data: null, error: null }) }),
}));
vi.mock("@/lib/lgpd/repository", () => ({
  findLgpdRequest: vi.fn(async () => h.estado.pedido),
  findContactByExternalId: vi.fn(async () => null),
}));
vi.mock("@/lib/lgpd/aprovacao-da-plataforma", () => ({
  exigeAprovacaoDaPlataforma: () => true,
  aprovadoPelaPlataforma: async () => true,
}));
vi.mock("@/lib/channels/desligar-da-organizacao", () => ({
  fecharEntradaDaOrganizacao: vi.fn(async () => {
    h.estado.passos.push("entrada_fechada");
    return { arquivados: 1, canais: [], voz: "nao_se_aplica" };
  }),
}));
vi.mock("@/lib/lgpd/redact-cascade", () => ({
  cascadeRedactContact: vi.fn(async (args: { contactId: string }) => {
    if (!h.estado.passos.includes("primeiro_contato")) h.estado.passos.push("primeiro_contato");
    const c = h.estado.contatos.find((x) => x.id === args.contactId);
    if (c) c.is_anonymized = true;
    return { alreadyAnonymized: false, counts: { contacts: 1 }, mediaPaths: [] };
  }),
}));
vi.mock("@/lib/lgpd/aviso-apos-apagar", () => ({ avisarTitularAposApagamento: vi.fn() }));
vi.mock("@/lib/instalacao/config", () => ({ valorDaInstalacao: vi.fn(async () => ({ valor: null })) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { processLgpdRedact } from "@/workers/lgpd-redact-worker";

const evento = {
  id: "fb620000-0000-4000-8000-000000000143",
  organization_id: ORG,
  event_type: "lgpd.redact_received",
  entity_kind: "lgpd_request",
  entity_id: PEDIDO,
  payload: { request_id: PEDIDO, scope: "tenant", emergency: true },
  metadata: {},
} as unknown as EventRow;

beforeEach(() => {
  h.estado.passos = [];
  h.estado.contatos = Array.from({ length: 250 }, (_, i) => ({
    id: `fb620000-0000-4000-8001-${String(i + 1).padStart(12, "0")}`,
    organization_id: ORG,
    is_anonymized: false,
  }));
  h.estado.pedido = {
    id: PEDIDO,
    organization_id: ORG,
    request_type: "store_redact",
    status: "received",
    attempts: 0,
    scope: "tenant",
    contact_id: null,
    external_customer_id: null,
    request_payload: {},
  };
});

describe("anonimizar a empresa inteira", () => {
  it("anonimiza os 250 contatos, além das duas primeiras páginas, e conclui", async () => {
    const r = await processLgpdRedact(evento);
    expect(h.estado.contatos.filter((c) => !c.is_anonymized)).toHaveLength(0);
    expect(r).toMatchObject({ status: "ok", detail: "tenant_completed" });
    expect(h.estado.pedido).toMatchObject({ status: "completed" });
    expect((h.estado.pedido.result as { processed: number }).processed).toBe(250);
  });

  it("fecha a entrada antes do primeiro contato", async () => {
    await processLgpdRedact(evento);
    expect(h.estado.passos.slice(0, 2)).toEqual(["entrada_fechada", "primeiro_contato"]);
  });
});
