// @vitest-environment node
/**
 * ANONIMIZAR PELO BOTÃO LEVA A FOTO E OS ANEXOS DOS NEGÓCIOS, COMO O PEDIDO FORMAL.
 *
 * O pedido formal (`workers/lgpd-redact-worker.ts` → `cascadeRedactContact`)
 * enfileirava a foto de perfil e apagava os anexos dos negócios antes da RPC.
 * O botão da ficha (`POST /api/v1/lgpd/anonymize`) chamava só a RPC: o mesmo
 * titular tinha dois desfechos conforme a porta, e o anexo do negócio de quem
 * foi anonimizado seguia abrindo para qualquer membro. Decisão do dono:
 * anonimizar APAGA a foto e os anexos, nos dois caminhos.
 *
 * Três partes:
 *  1. a etapa de arquivos é UMA função (`prepararArquivosDoTitular`), com o
 *     cliente de serviço escopado pela organização, e aceita o botão sem pedido;
 *  2. a rota a chama depois da autorização e ANTES do passo transacional, e
 *     falha fechada (sem fila, a RPC não roda);
 *  3. a mídia do anexo não assina para titular anonimizado.
 */
import { NextRequest } from "next/server";

import type * as Cascata from "@/lib/lgpd/cascata";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const ORG = "fa420000-0000-4000-8000-0000000000a1";
  const CONTATO = "fa420000-0000-4000-8000-0000000000a2";
  const LEAD = "fa420000-0000-4000-8000-0000000000a3";
  const ANEXO = "fa420000-0000-4000-8000-0000000000a4";
  const db: Record<string, Record<string, unknown>[]> = {};
  const ops: string[] = [];
  const filas: Record<string, unknown>[] = [];
  const apagados: Array<{ tabela: string; filtros: Array<[string, unknown]> }> = [];
  const atualizados: Array<{ tabela: string; patch: Record<string, unknown>; filtros: Array<[string, unknown]> }> = [];
  const assinar = vi.fn();
  let falhaNaFila = false;

  function consulta(tabela: string) {
    const filtros: Array<[string, unknown]> = [];
    const casam = (l: Record<string, unknown>) =>
      filtros.every(([c, v]) => (Array.isArray(v) ? v.includes(l[c]) : l[c] === v));
    let modo: "select" | "delete" | "update" = "select";
    let patch: Record<string, unknown> = {};
    const resolver = async () => {
      if (modo === "delete") {
        ops.push(`delete:${tabela}`);
        apagados.push({ tabela, filtros: [...filtros] });
        return { error: null };
      }
      if (modo === "update") {
        ops.push(`update:${tabela}`);
        atualizados.push({ tabela, patch, filtros: [...filtros] });
        return { error: null };
      }
      ops.push(`select:${tabela}`);
      return { data: (db[tabela] ?? []).filter(casam), error: null };
    };
    const b: Record<string, unknown> = {
      select: () => b,
      not: () => b,
      is: () => b,
      limit: () => b,
      order: () => b,
      eq: (c: string, v: unknown) => {
        filtros.push([c, v]);
        return b;
      },
      in: (c: string, v: unknown[]) => {
        filtros.push([c, v]);
        return b;
      },
      delete: () => {
        modo = "delete";
        return b;
      },
      update: (p: Record<string, unknown>) => {
        modo = "update";
        patch = p;
        return b;
      },
      upsert: async (linha: Record<string, unknown>) => {
        ops.push(`fila:${String(linha.bucket)}`);
        if (falhaNaFila) return { error: { message: "fila indisponível" } };
        filas.push(linha);
        return { error: null };
      },
      maybeSingle: async () => {
        const r = (await resolver()) as { data?: Record<string, unknown>[] };
        return { data: r.data?.[0] ?? null, error: null };
      },
      single: async () => {
        const r = (await resolver()) as { data?: Record<string, unknown>[] };
        return { data: r.data?.[0] ?? null, error: null };
      },
      then: (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) => resolver().then(ok, falha),
    };
    return b;
  }

  return {
    ORG,
    CONTATO,
    LEAD,
    ANEXO,
    db,
    ops,
    filas,
    apagados,
    atualizados,
    assinar,
    consulta,
    falhar: (v: boolean) => {
      falhaNaFila = v;
    },
  };
});

const { ORG, CONTATO, LEAD, ANEXO } = h;
const CAMINHO_DO_ANEXO = `${ORG}/leads/${LEAD}/comprovante/${ANEXO}.pdf`;
const FOTO = `${ORG}/avatars/${CONTATO}.jpg`;

const rpcDaSessao = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: h.consulta,
    rpc: vi.fn(async () => ({ data: { already_anonymized: false }, error: null })),
    storage: { from: () => ({ createSignedUrl: h.assinar }) },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    from: h.consulta,
    rpc: (...args: unknown[]) => {
      h.ops.push(`rpc:${String(args[0])}`);
      return rpcDaSessao(...args);
    },
    auth: { getUser: async () => ({ data: { user: { id: "fa420000-0000-4000-8000-0000000000a9" } }, error: null }) },
  })),
}));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => {
    h.ops.push("requireRole");
    return {
      ok: true,
      user: { id: "fa420000-0000-4000-8000-0000000000a9", idioma: "pt-BR" },
      org: { orgId: "fa420000-0000-4000-8000-0000000000a1", name: "Org", role: "admin" },
    };
  }),
}));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock("@/lib/lgpd/cascata", async (importOriginal) => ({
  ...(await importOriginal<typeof Cascata>()),
  completarRedacaoDoContato: vi.fn(async () => ({
    leadsRedigidas: [],
    atividadesRedigidas: 0,
    memoriasRedigidas: 0,
    runsRedigidas: 0,
    estadosRedigidos: 0,
    socialIdentidadeRedigida: false,
    transcricoesRedigidas: 0,
    tabelas: [],
    falhas: [],
  })),
}));

import { GET as midiaDoAnexo } from "@/app/api/v1/leads/[id]/attachments/[attachmentId]/media/route";
import { POST as anonimizar } from "@/app/api/v1/lgpd/anonymize/route";
import { prepararArquivosDoTitular } from "@/lib/lgpd/redact-cascade";

function semear(opcoes: { anonimizado?: boolean } = {}) {
  for (const k of Object.keys(h.db)) delete h.db[k];
  h.ops.length = 0;
  h.filas.length = 0;
  h.apagados.length = 0;
  h.atualizados.length = 0;
  h.falhar(false);
  h.db.contacts = [
    {
      id: CONTATO,
      organization_id: ORG,
      is_anonymized: opcoes.anonimizado ?? false,
      anonymized_at: null,
      avatar_storage_path: FOTO,
    },
  ];
  h.db.conversations = [];
  h.db.crm_leads = [{ id: LEAD, organization_id: ORG, contact_id: CONTATO }];
  h.db.crm_lead_attachments = [
    { id: ANEXO, organization_id: ORG, lead_id: LEAD, storage_path: CAMINHO_DO_ANEXO },
  ];
}

beforeEach(() => {
  vi.clearAllMocks();
  semear();
  rpcDaSessao.mockImplementation(async (nome: string) =>
    nome === "fn_lgpd_anonymize_contact"
      ? { data: { already_anonymized: false, anonymized_at: "2026-11-11T12:00:00.000Z" }, error: null }
      : { data: null, error: null },
  );
  h.assinar.mockResolvedValue({ data: { signedUrl: "https://storage.local/assinado" }, error: null });
});

const pedidoDeAnonimizar = () =>
  new NextRequest("http://localhost/api/v1/lgpd/anonymize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ contact_id: CONTATO, justification: "pedido do titular por telefone" }),
  });

describe("prepararArquivosDoTitular: a etapa de arquivos dos dois caminhos", () => {
  it("enfileira a foto, enfileira e apaga os anexos dos negócios, tudo na organização", async () => {
    const feito = await prepararArquivosDoTitular({ organizationId: ORG, contactId: CONTATO, requestId: null });

    expect(feito).toEqual({ fotoEnfileirada: true, anexosApagados: 1 });
    expect(h.filas).toEqual([
      expect.objectContaining({ organization_id: ORG, request_id: null, bucket: "whatsapp-media", object_path: FOTO }),
      expect.objectContaining({ organization_id: ORG, request_id: null, bucket: "internal-media", object_path: CAMINHO_DO_ANEXO }),
    ]);
    const zerouFoto = h.atualizados.find((u) => u.tabela === "contacts");
    expect(zerouFoto?.patch).toMatchObject({ avatar_storage_path: null });
    expect(zerouFoto?.filtros).toContainEqual(["organization_id", ORG]);
    const apagou = h.apagados.find((a) => a.tabela === "crm_lead_attachments");
    expect(apagou?.filtros).toContainEqual(["organization_id", ORG]);
    expect(apagou?.filtros).toContainEqual(["lead_id", [LEAD]]);
  });
});

describe("prepararArquivosDoTitular: o PDF das propostas e o pacote do titular (lote 6)", () => {
  const PROPOSTA = "fb620000-0000-4000-8000-000000000151";
  const PEDIDO = "fb620000-0000-4000-8000-000000000152";
  const PEDIDO_DE_ANONIMIZAR = "fb620000-0000-4000-8000-000000000153";

  it("enfileira o PDF de toda proposta (mesmo sem pdf_path) e o relatório e os dados de cada pedido de dados", async () => {
    // A proposta cujo envio falhou depois de subir o PDF não guarda o caminho.
    h.db.crm_proposals = [{ id: PROPOSTA, organization_id: ORG, contact_id: CONTATO, pdf_path: null }];
    h.db.lgpd_requests = [
      { id: PEDIDO, organization_id: ORG, contact_id: CONTATO, request_type: "data_request" },
      { id: PEDIDO_DE_ANONIMIZAR, organization_id: ORG, contact_id: CONTATO, request_type: "redact" },
    ];

    await prepararArquivosDoTitular({ organizationId: ORG, contactId: CONTATO, requestId: null });

    const pares = h.filas.map((f) => `${String(f.bucket)}:${String(f.object_path)}`);
    expect(pares).toContain(`propostas:${ORG}/${PROPOSTA}.pdf`);
    expect(pares).toContain(`lgpd-exports:${ORG}/${PEDIDO}/report.pdf`);
    expect(pares).toContain(`lgpd-exports:${ORG}/${PEDIDO}/data.json`);
    // O atestado fica, e o pedido de anonimização não tem pacote.
    expect(pares.some((p) => p.includes("atestado"))).toBe(false);
    expect(pares.some((p) => p.includes(PEDIDO_DE_ANONIMIZAR))).toBe(false);
    for (const linha of h.filas) expect(linha.organization_id).toBe(ORG);
  });
});

describe("POST /api/v1/lgpd/anonymize: o botão leva os arquivos", () => {
  it("roda a etapa de arquivos depois da autorização e ANTES do passo transacional", async () => {
    const res = await anonimizar(pedidoDeAnonimizar());
    expect(res.status).toBe(200);

    const autorizou = h.ops.indexOf("requireRole");
    const fila = h.ops.indexOf("fila:whatsapp-media");
    const anexos = h.ops.indexOf("delete:crm_lead_attachments");
    const rpc = h.ops.indexOf("rpc:fn_lgpd_anonymize_contact");
    expect(autorizou).toBeGreaterThanOrEqual(0);
    expect(fila).toBeGreaterThan(autorizou);
    expect(anexos).toBeGreaterThan(autorizou);
    expect(rpc).toBeGreaterThan(fila);
    expect(rpc).toBeGreaterThan(anexos);
    expect(h.filas.map((f) => f.object_path)).toEqual([FOTO, CAMINHO_DO_ANEXO]);
  });

  it("na retomada, o que ficou para trás é levado e o desfecho diz que houve trabalho", async () => {
    semear({ anonimizado: true });
    rpcDaSessao.mockImplementation(async (nome: string) =>
      nome === "fn_lgpd_anonymize_contact"
        ? { data: { already_anonymized: true, anonymized_at: "2026-10-01T12:00:00.000Z" }, error: null }
        : { data: null, error: null },
    );
    const res = await anonimizar(pedidoDeAnonimizar());
    const corpo = (await res.json()) as { data?: { action?: string } };
    expect(res.status).toBe(200);
    expect(corpo.data?.action).toBe("resumed");
    expect(h.apagados.map((a) => a.tabela)).toContain("crm_lead_attachments");
  });

  it("falha FECHADA: sem a fila, o passo transacional não roda", async () => {
    h.falhar(true);
    const res = await anonimizar(pedidoDeAnonimizar());
    expect(res.status).toBe(500);
    expect(h.ops).not.toContain("rpc:fn_lgpd_anonymize_contact");
  });
});

describe("GET da mídia do anexo: titular anonimizado não abre", () => {
  const ctx = { params: Promise.resolve({ id: LEAD, attachmentId: ANEXO }) };
  const pedido = () => new NextRequest(`http://localhost/api/v1/leads/${LEAD}/attachments/${ANEXO}/media`);

  it("o anexo que sobrou de titular anonimizado responde 404 sem assinar", async () => {
    semear({ anonimizado: true });
    const res = await midiaDoAnexo(pedido(), ctx);
    expect(res.status).toBe(404);
    expect(h.assinar).not.toHaveBeenCalled();
  });

  it("CONTROLE: o anexo de titular comum segue abrindo", async () => {
    const res = await midiaDoAnexo(pedido(), ctx);
    expect(res.status).toBe(302);
    expect(h.assinar).toHaveBeenCalledTimes(1);
  });
});
