// @vitest-environment node
/**
 * Quem aprova a anonimização da empresa inteira (`store_redact`).
 *
 *   - A rota da EMPRESA (`/api/v1/lgpd/requests/[id]/approve`) recusa este tipo,
 *     sem emitir evento nem mudar o estado. Controle: ela segue aprovando a
 *     anonimização de um contato.
 *   - A rota da PLATAFORMA (`/api/v1/admin/lgpd/requests/[id]/approve`) aprova:
 *     move o pedido de `received` para `processing` com troca condicional e
 *     emite `lgpd.redact_received` com a marca que o worker confere. Ela recusa
 *     quem não é administrador da instalação com escrita, recusa outro tipo de
 *     pedido e recusa pedido que já saiu de `received`.
 */
import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "f5000000-0000-4000-8000-000000000020";
const PEDIDO = "f5000000-0000-4000-8000-000000000021";
const ADMIN_DA_PLATAFORMA = "f5000000-0000-4000-8000-000000000022";

const h = vi.hoisted(() => {
  const estado = {
    tipo: "store_redact" as string,
    escopo: "tenant" as string,
    status: "received" as string,
    /** O guarda da plataforma: `null` deixa passar; um código lança a recusa. */
    recusaDaPlataforma: null as null | "forbidden_scope" | "mfa_required" | "nao_admin",
    atualizacoes: [] as Array<{ valores: Record<string, unknown>; filtros: Record<string, unknown> }>,
    emitidos: [] as Array<Record<string, unknown>>,
  };

  function criar() {
    return {
      from(tabela: string) {
        const filtros: Record<string, unknown> = {};
        let atualizacao: Record<string, unknown> | null = null;
        const resposta = () => {
          if (tabela === "lgpd_requests" && atualizacao) {
            // A troca condicional só acha a linha se ela ainda está no estado pedido.
            const casou = filtros["status"] === undefined || filtros["status"] === estado.status;
            return { data: casou ? { id: PEDIDO } : null, error: null };
          }
          if (tabela === "lgpd_requests") {
            return {
              data: {
                id: PEDIDO,
                organization_id: ORG,
                request_type: estado.tipo,
                scope: estado.escopo,
                status: estado.status,
                emergency: true,
                contact_id: estado.escopo === "contact" ? "f5000000-0000-4000-8000-000000000023" : null,
                external_customer_id: null,
                due_at: "2026-11-24T00:00:00.000Z",
                request_payload: { expected_contacts_count: 4 },
              },
              error: null,
            };
          }
          if (tabela === "organizations") return { data: { country: "BR" }, error: null };
          return { data: null, error: null };
        };
        const cadeia: Record<string, unknown> = {};
        cadeia.select = () => cadeia;
        cadeia.eq = (col: string, v: unknown) => {
          filtros[col] = v;
          return cadeia;
        };
        cadeia.insert = () => cadeia;
        cadeia.update = (valores: Record<string, unknown>) => {
          atualizacao = valores;
          if (tabela === "lgpd_requests") estado.atualizacoes.push({ valores, filtros });
          return cadeia;
        };
        cadeia.maybeSingle = async () => resposta();
        cadeia.single = async () => ({ data: { id: "k1" }, error: null });
        cadeia.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null }).then(res, rej);
        return cadeia;
      },
      rpc: async (nome: string, args: Record<string, unknown>) => {
        if (nome === "emit_event") estado.emitidos.push(args);
        return { data: null, error: null };
      },
    };
  }
  return { estado, criar };
});

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => ({
    ok: true,
    user: { id: "f5000000-0000-4000-8000-000000000024", email: "ana@loja.test", full_name: "Ana", idioma: "pt-BR" },
    org: { orgId: ORG, role: "admin" },
  })),
}));
vi.mock("@/lib/auth/requirePlatformAdmin", () => ({
  requirePlatformAdminEscrita: vi.fn(async () => {
    if (h.estado.recusaDaPlataforma) throw new Error(h.estado.recusaDaPlataforma);
    return { user: { id: ADMIN_DA_PLATAFORMA }, platformAdmin: { user_id: ADMIN_DA_PLATAFORMA, scope: "full" } };
  }),
  falhaDaEscritaDePlatformAdmin: (err: Error) =>
    NextResponse.json({ error: { code: err.message, message: err.message } }, { status: 403 }),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => h.criar() }));

import { POST as aprovarPelaEmpresa } from "@/app/api/v1/lgpd/requests/[id]/approve/route";
import { POST as aprovarPelaPlataforma } from "@/app/api/v1/admin/lgpd/requests/[id]/approve/route";

function pedidoHttp(caminho: string) {
  return new NextRequest(`http://localhost${caminho}`, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
    body: JSON.stringify({ approved_reason: "loja desinstalou o app, conferido" }),
  });
}

const pelaEmpresa = () =>
  aprovarPelaEmpresa(pedidoHttp(`/api/v1/lgpd/requests/${PEDIDO}/approve`), {
    params: Promise.resolve({ id: PEDIDO }),
  });
const pelaPlataforma = () =>
  aprovarPelaPlataforma(pedidoHttp(`/api/v1/admin/lgpd/requests/${PEDIDO}/approve`), {
    params: Promise.resolve({ id: PEDIDO }),
  });

beforeEach(() => {
  h.estado.tipo = "store_redact";
  h.estado.escopo = "tenant";
  h.estado.status = "received";
  h.estado.recusaDaPlataforma = null;
  h.estado.atualizacoes = [];
  h.estado.emitidos = [];
});

describe("a empresa não aprova a anonimização dela inteira", () => {
  it("a rota da empresa recusa store_redact sem emitir nem mudar o estado", async () => {
    const res = await pelaEmpresa();
    expect(res.status).toBe(403);
    expect(h.estado.emitidos).toEqual([]);
    expect(h.estado.atualizacoes).toEqual([]);
  });

  it("controle: a rota da empresa segue aprovando a anonimização de um contato", async () => {
    h.estado.tipo = "redact";
    h.estado.escopo = "contact";
    const res = await pelaEmpresa();
    expect(res.status).toBe(200);
    expect(h.estado.emitidos.map((e) => e.p_event_type)).toEqual(["lgpd.redact_received"]);
  });
});

describe("o administrador da instalação aprova a anonimização da empresa", () => {
  it("aprova: troca condicional para processing e evento com a marca da plataforma", async () => {
    const res = await pelaPlataforma();
    expect(res.status, await res.clone().text()).toBe(200);
    expect(h.estado.atualizacoes).toHaveLength(1);
    expect(h.estado.atualizacoes[0]?.valores.status).toBe("processing");
    expect(h.estado.atualizacoes[0]?.filtros).toMatchObject({ id: PEDIDO, organization_id: ORG, status: "received" });
    expect(h.estado.emitidos).toHaveLength(1);
    expect(h.estado.emitidos[0]).toMatchObject({
      p_event_type: "lgpd.redact_received",
      p_organization_id: ORG,
      p_payload: {
        request_id: PEDIDO,
        scope: "tenant",
        manually_approved: true,
        approved_by: ADMIN_DA_PLATAFORMA,
        aprovacao: "plataforma",
      },
    });
  });

  it.each(["forbidden_scope", "mfa_required", "nao_admin"] as const)(
    "recusa quem não pode escrever no painel (%s)",
    async (recusa) => {
      h.estado.recusaDaPlataforma = recusa;
      const res = await pelaPlataforma();
      expect(res.status).toBe(403);
      expect(h.estado.emitidos).toEqual([]);
      expect(h.estado.atualizacoes).toEqual([]);
    },
  );

  it("recusa outro tipo de pedido, que é da própria empresa", async () => {
    h.estado.tipo = "redact";
    h.estado.escopo = "contact";
    const res = await pelaPlataforma();
    expect(res.status).toBe(409);
    expect(h.estado.emitidos).toEqual([]);
  });

  it("recusa pedido que já saiu de received", async () => {
    h.estado.status = "processing";
    const res = await pelaPlataforma();
    expect(res.status).toBe(409);
    expect(h.estado.emitidos).toEqual([]);
  });
});
