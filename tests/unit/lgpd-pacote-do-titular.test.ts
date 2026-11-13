/**
 * Lote 6: o pacote do titular (relatório e arquivo de dados) tem prazo de vida.
 *
 * - Passado o prazo depois da entrega, os dois arquivos vão para a fila de
 *   remoção e o pedido ganha a marca `pacote_expirado_em`; o atestado nunca.
 * - O piso de 7 dias vale mesmo se quem chama pedir menos.
 * - A tela do pedido não assina mais o pacote quando o titular foi
 *   anonimizado ou quando o prazo venceu.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "fb620000-0000-4000-8000-000000000180";
const PEDIDO = "fb620000-0000-4000-8000-000000000182";
const CONTATO = "fb620000-0000-4000-8000-000000000183";

const h = vi.hoisted(() => ({
  pedidos: [] as Array<Record<string, unknown>>,
  contato: null as Record<string, unknown> | null,
  filtros: [] as Array<[string, string, unknown]>,
  filas: [] as Array<Record<string, unknown>>,
  marcas: [] as Array<{ patch: Record<string, unknown>; filtros: Array<[string, unknown]> }>,
  assinados: [] as string[],
}));

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => ({ ok: true, user: { idioma: "pt-BR" }, org: { orgId: "fb620000-0000-4000-8000-000000000180" } })),
}));

function consulta(tabela: string) {
  const filtros: Array<[string, unknown]> = [];
  let patch: Record<string, unknown> | null = null;
  const dados = () => {
    if (tabela === "lgpd_requests") return h.pedidos;
    if (tabela === "contacts") return h.contato ? [h.contato] : [];
    return [];
  };
  const b: Record<string, unknown> = {
    select: () => b,
    order: () => b,
    limit: () => b,
    or: () => b,
    eq: (c: string, v: unknown) => (filtros.push([c, v]), h.filtros.push([tabela, `eq:${c}`, v]), b),
    lt: (c: string, v: unknown) => (h.filtros.push([tabela, `lt:${c}`, v]), b),
    is: (c: string, v: unknown) => (h.filtros.push([tabela, `is:${c}`, v]), b),
    update: (p: Record<string, unknown>) => ((patch = p), b),
    upsert: async (linha: Record<string, unknown>) => {
      h.filas.push(linha);
      return { error: null };
    },
    maybeSingle: async () => ({ data: dados()[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => {
      if (patch) h.marcas.push({ patch, filtros: [...filtros] });
      return Promise.resolve({ data: patch ? null : dados(), error: null }).then(ok, erro);
    },
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: consulta,
    storage: {
      from: () => ({
        createSignedUrl: async (path: string) => {
          h.assinados.push(path);
          return { data: { signedUrl: `https://storage.invalid/${path}` }, error: null };
        },
      }),
    },
  }),
}));

import { GET } from "@/app/api/v1/lgpd/requests/[id]/route";
import { expirarPacotesDoTitular, pacoteExpirado } from "@/lib/lgpd/pacote-do-titular";
import { createAdminClient } from "@/lib/supabase/admin";

beforeEach(() => {
  h.pedidos = [];
  h.contato = null;
  h.filtros = [];
  h.filas = [];
  h.marcas = [];
  h.assinados = [];
});

describe("expirarPacotesDoTitular", () => {
  const agora = new Date("2026-11-12T12:00:00.000Z");

  it("enfileira os dois arquivos do pedido vencido e marca o pedido; nunca o atestado", async () => {
    h.pedidos = [{ id: PEDIDO, organization_id: ORG, result: { pdf_path: `${ORG}/${PEDIDO}/report.pdf`, atestado: { path: "x" } } }];
    const r = await expirarPacotesDoTitular(createAdminClient(), { dias: 30, agora, limite: 100 });

    expect(r.expirados).toEqual([{ organizationId: ORG, pedidoId: PEDIDO }]);
    expect(h.filas.map((f) => `${String(f.bucket)}:${String(f.object_path)}`)).toEqual([
      `lgpd-exports:${ORG}/${PEDIDO}/report.pdf`,
      `lgpd-exports:${ORG}/${PEDIDO}/data.json`,
    ]);
    const marca = h.marcas.at(-1)!;
    expect(marca.patch.result).toMatchObject({ pacote_expirado_em: agora.toISOString(), atestado: { path: "x" } });
    expect(marca.filtros).toContainEqual(["organization_id", ORG]);
    // Só pedido de dados entregue, antes do corte e ainda não expirado.
    expect(h.filtros).toContainEqual(["lgpd_requests", "eq:request_type", "data_request"]);
    expect(h.filtros).toContainEqual(["lgpd_requests", "eq:status", "completed"]);
    expect(h.filtros).toContainEqual(["lgpd_requests", "is:result->>pacote_expirado_em", null]);
    expect(h.filtros).toContainEqual(["lgpd_requests", "lt:completed_at", "2026-10-13T12:00:00.000Z"]);
  });

  it("o piso de 7 dias vale mesmo se pedirem menos", async () => {
    await expirarPacotesDoTitular(createAdminClient(), { dias: 1, agora, limite: 100 });
    expect(h.filtros).toContainEqual(["lgpd_requests", "lt:completed_at", "2026-11-05T12:00:00.000Z"]);
  });

  it("pacoteExpirado lê a marca", () => {
    expect(pacoteExpirado({ pacote_expirado_em: "2026-11-12T00:00:00Z" })).toBe(true);
    expect(pacoteExpirado({ pdf_path: "x" })).toBe(false);
    expect(pacoteExpirado(null)).toBe(false);
  });
});

describe("GET /api/v1/lgpd/requests/[id]: pacote fora do ar não é assinado", () => {
  const pedido = (result: Record<string, unknown>) => ({
    id: PEDIDO,
    organization_id: ORG,
    contact_id: CONTATO,
    status: "completed",
    request_payload: {},
    result: { pdf_path: `${ORG}/${PEDIDO}/report.pdf`, json_path: `${ORG}/${PEDIDO}/data.json`, ...result },
  });
  const pedir = async () => {
    const r = await GET(new NextRequest(`http://localhost/api/v1/lgpd/requests/${PEDIDO}`), {
      params: Promise.resolve({ id: PEDIDO }),
    });
    expect(r.status).toBe(200);
    return ((await r.json()) as { data: { signed_pdf_url: string | null; signed_json_url: string | null } }).data;
  };

  it("controle: titular comum, pacote no prazo, os dois links saem", async () => {
    h.pedidos = [pedido({})];
    h.contato = { display_name: "Titular", email: null, is_anonymized: false };
    const d = await pedir();
    expect(d.signed_pdf_url).not.toBeNull();
    expect(d.signed_json_url).not.toBeNull();
  });

  it("titular anonimizado: nenhum link", async () => {
    h.pedidos = [pedido({})];
    h.contato = { display_name: "Cliente Anonimizado #1", email: null, is_anonymized: true };
    const d = await pedir();
    expect(d).toMatchObject({ signed_pdf_url: null, signed_json_url: null });
    expect(h.assinados).toEqual([]);
  });

  it("pacote que passou do prazo: nenhum link", async () => {
    h.pedidos = [pedido({ pacote_expirado_em: "2026-11-01T00:00:00.000Z" })];
    h.contato = { display_name: "Titular", email: null, is_anonymized: false };
    const d = await pedir();
    expect(d).toMatchObject({ signed_pdf_url: null, signed_json_url: null });
    expect(h.assinados).toEqual([]);
  });
});
