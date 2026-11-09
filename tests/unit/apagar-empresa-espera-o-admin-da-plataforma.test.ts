// @vitest-environment node
/**
 * Anonimizar a empresa inteira espera o administrador da instalação.
 *
 * O pedido `store_redact` (escopo tenant) nasce do webhook da Nuvemshop e é
 * irreversível. O worker real (`workers/lgpd-redact-worker.ts`) só o executa
 * quando o evento traz a aprovação da rota da plataforma E o banco confirma que
 * quem aprovou é administrador da instalação com escopo de escrita. Sem isso o
 * evento é consumido sem efeito e o pedido continua `received`.
 *
 * Controles: o pedido aprovado pela plataforma anda, e a anonimização de UM
 * contato (escopo contact) não passou a depender dessa aprovação.
 *
 * O aviso na lista do painel (`empresasAguardandoAprovacao`) também é medido
 * aqui: o pedido parado precisa aparecer para quem o destrava, com os dias que
 * faltam para o prazo.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EventRow } from "@/lib/event-log/dispatcher";
import type { AdminLgpdRequest } from "@/hooks/useAdminLGPDRequests";

const ORG = "f5000000-0000-4000-8000-000000000010";
const PEDIDO = "f5000000-0000-4000-8000-000000000011";
const ADMIN_DA_PLATAFORMA = "f5000000-0000-4000-8000-000000000012";
const ADMIN_DA_EMPRESA = "f5000000-0000-4000-8000-000000000013";

const h = vi.hoisted(() => {
  const estado = {
    pedido: {} as Record<string, unknown>,
    /** Quem está em `platform_admins` com escopo full e acesso ativo. */
    adminsDaPlataforma: new Set<string>(),
    atualizacoesDoPedido: [] as Array<Record<string, unknown>>,
  };

  function criar() {
    return {
      from(tabela: string) {
        const filtros: Record<string, unknown> = {};
        const cadeia: Record<string, unknown> = {};
        cadeia.select = () => cadeia;
        cadeia.eq = (col: string, v: unknown) => {
          filtros[col] = v;
          return cadeia;
        };
        cadeia.is = () => cadeia;
        cadeia.in = () => cadeia;
        cadeia.order = () => cadeia;
        cadeia.range = () => cadeia;
        cadeia.limit = () => cadeia;
        cadeia.gt = () => cadeia;
        cadeia.update = (valores: Record<string, unknown>) => {
          if (tabela === "lgpd_requests") estado.atualizacoesDoPedido.push(valores);
          return cadeia;
        };
        cadeia.insert = () => cadeia;
        const resposta = () => {
          if (tabela === "platform_admins") {
            const id = filtros["user_id"];
            const ok = typeof id === "string" && estado.adminsDaPlataforma.has(id) && filtros["scope"] === "full";
            return { data: ok ? { user_id: id } : null, error: null };
          }
          return { data: tabela === "contacts" ? [] : null, error: null, count: 0 };
        };
        cadeia.maybeSingle = async () => resposta();
        cadeia.single = async () => resposta();
        cadeia.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
          Promise.resolve(resposta()).then(res, rej);
        return cadeia;
      },
      rpc: async () => ({ data: null, error: null }),
      storage: { from: () => ({ upload: async () => ({ error: null }) }) },
    };
  }
  return { estado, criar };
});

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => h.criar() }));
vi.mock("@/lib/lgpd/repository", () => ({
  findLgpdRequest: vi.fn(async () => h.estado.pedido),
  findContactByExternalId: vi.fn(async () => null),
}));
vi.mock("@/lib/lgpd/redact-cascade", () => ({
  cascadeRedactContact: vi.fn(async () => ({ ok: true, aggregate_counts: {} })),
}));
vi.mock("@/lib/lgpd/aviso-apos-apagar", () => ({
  avisarTitularAposApagamento: vi.fn(async () => ({ enviado: false })),
}));
vi.mock("@/lib/instalacao/config", () => ({ valorDaInstalacao: vi.fn(async () => ({ valor: null })) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { processLgpdRedact } from "@/workers/lgpd-redact-worker";
import { empresasAguardandoAprovacao } from "@/components/admin/lgpd/LgpdRiskBanner";

function pedido(tipo: "store_redact" | "redact", escopo: "tenant" | "contact") {
  return {
    id: PEDIDO,
    organization_id: ORG,
    request_type: tipo,
    status: "received",
    attempts: 0,
    scope: escopo,
    contact_id: escopo === "contact" ? "f5000000-0000-4000-8000-000000000014" : null,
    external_customer_id: null,
    request_payload: {},
    received_at: "2026-11-01T12:00:00.000Z",
    due_at: "2026-11-22T12:00:00.000Z",
  };
}

function evento(payload: Record<string, unknown>): EventRow {
  return {
    id: "f5000000-0000-4000-8000-000000000015",
    organization_id: ORG,
    event_type: "lgpd.redact_received",
    entity_kind: "lgpd_request",
    entity_id: PEDIDO,
    payload: { request_id: PEDIDO, ...payload },
    metadata: {},
  } as unknown as EventRow;
}

const andou = () => h.estado.atualizacoesDoPedido.some((u) => u["status"] === "processing");

beforeEach(() => {
  h.estado.atualizacoesDoPedido = [];
  h.estado.adminsDaPlataforma = new Set([ADMIN_DA_PLATAFORMA]);
});

describe("o worker não anonimiza a empresa inteira sem o administrador da instalação", () => {
  it("o evento do webhook, sem aprovação, é consumido sem efeito", async () => {
    h.estado.pedido = pedido("store_redact", "tenant");
    const r = await processLgpdRedact(evento({ scope: "tenant", emergency: true }));
    expect(r.detail).toBe("awaiting_platform_approval");
    expect(andou()).toBe(false);
  });

  it("aprovação vinda de quem não é administrador da instalação não basta", async () => {
    h.estado.pedido = pedido("store_redact", "tenant");
    const r = await processLgpdRedact(
      evento({ scope: "tenant", manually_approved: true, approved_by: ADMIN_DA_EMPRESA, aprovacao: "plataforma" }),
    );
    expect(r.detail).toBe("awaiting_platform_approval");
    expect(andou()).toBe(false);
  });

  it("a marca da aprovação da empresa (sem a origem da plataforma) não basta", async () => {
    h.estado.pedido = pedido("store_redact", "tenant");
    const r = await processLgpdRedact(
      evento({ scope: "tenant", manually_approved: true, approved_by: ADMIN_DA_PLATAFORMA }),
    );
    expect(r.detail).toBe("awaiting_platform_approval");
    expect(andou()).toBe(false);
  });

  it("controle: aprovado pelo administrador da instalação, o pedido anda", async () => {
    h.estado.pedido = pedido("store_redact", "tenant");
    const r = await processLgpdRedact(
      evento({ scope: "tenant", manually_approved: true, approved_by: ADMIN_DA_PLATAFORMA, aprovacao: "plataforma" }),
    );
    expect(r.detail).not.toBe("awaiting_platform_approval");
    expect(andou()).toBe(true);
  });

  it("controle: anonimizar um contato não depende da aprovação da plataforma", async () => {
    h.estado.pedido = pedido("redact", "contact");
    const r = await processLgpdRedact(evento({ scope: "contact" }));
    expect(r.detail).not.toBe("awaiting_platform_approval");
    expect(andou()).toBe(true);
  });
});

describe("o aviso na lista do painel da plataforma", () => {
  const linha = (over: Partial<AdminLgpdRequest>): AdminLgpdRequest =>
    ({
      id: "x",
      organization_id: ORG,
      request_type: "store_redact",
      status: "received",
      received_at: "2026-11-01T12:00:00.000Z",
      due_at: "2026-11-22T12:00:00.000Z",
      completed_at: null,
      contact_id: null,
      external_customer_id: null,
      attempts: 0,
      emergency: true,
      scope: "tenant",
      error_message: null,
      tenant_name: "Loja Ficticia",
      tenant_slug: "loja-ficticia",
      risk_level: "ok",
      ...over,
    }) as AdminLgpdRequest;

  it("mostra o pedido de apagar a empresa que espera aprovação, com os dias até o prazo", () => {
    const agora = new Date("2026-11-12T15:00:00.000Z");
    const lista = empresasAguardandoAprovacao(
      [
        linha({ id: "a", due_at: "2026-11-22T12:00:00.000Z" }),
        linha({ id: "b", due_at: "2026-11-14T12:00:00.000Z", tenant_name: "Outra" }),
        linha({ id: "c", status: "processing" }),
        linha({ id: "d", request_type: "redact", scope: "contact" }),
      ],
      agora,
    );
    expect(lista).toEqual([
      { id: "b", empresa: "Outra", dias: 2 },
      { id: "a", empresa: "Loja Ficticia", dias: 10 },
    ]);
  });
});
