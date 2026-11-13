// @vitest-environment node
/**
 * NEGÓCIO DE CONTATO PESSOAL NÃO ABRE PELO DOSSIÊ (lote 6).
 *
 * A ficha do negócio já respondia 404 para negócio de contato pessoal
 * (`getLeadHandler`). Duas rotas do dossiê liam pelo id sem perguntar pela
 * marca, e a RLS das tabelas delas não olha a marca:
 *
 *  - `GET /leads/[id]/timeline` (atividades do negócio, `crm_lead_activities`);
 *  - `GET /leads/[id]/contatos-relacionados` (nome e número das outras pessoas
 *    do negócio, `crm_lead_links` + `contacts`).
 *
 * As duas passam a responder o mesmo 404 mudo, e a lista de pessoas omite a
 * pessoa marcada como pessoal num negócio comum. A terceira irmã
 * (`/leads/[id]/mensagens`) não está aqui de propósito: ela lê `messages` pela
 * sessão, e a RLS da migration 9960 já esconde as mensagens de contato pessoal
 * (medido em `tests/invariants/lote4-lgpd.test.ts`).
 *
 * O dublê honra `eq` e `in`; cada caso de recusa confere também que o conteúdo
 * não foi lido, e um controle confere que o negócio comum segue abrindo.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ loadAuthUser: vi.fn(async () => ({ idioma: "pt-BR" })) }));
vi.mock("@/lib/auth/cadastro-de-mfa-na-sessao", () => ({
  recusaDeCadastroDeMfaDaSessao: vi.fn(async () => null),
}));

const ORG = "fb600000-0000-4000-8000-000000000030";
const LEAD = "fb600000-0000-4000-8000-000000000031";
const DONO = "fb600000-0000-4000-8000-000000000032";
const VIZINHA = "fb600000-0000-4000-8000-000000000033";
const PARCEIRO = "fb600000-0000-4000-8000-000000000034";

type Linha = Record<string, unknown>;

function montar(db: Record<string, Linha[]>) {
  const lidas: string[] = [];
  const from = (tabela: string) => {
    lidas.push(tabela);
    const eqs: [string, unknown][] = [];
    const ins: [string, unknown[]][] = [];
    const linhas = () =>
      (db[tabela] ?? []).filter(
        (l) => eqs.every(([c, v]) => l[c] === v) && ins.every(([c, v]) => v.includes(l[c])),
      );
    const elo: Record<string, unknown> = {
      select: () => elo,
      order: () => elo,
      limit: () => elo,
      or: () => elo,
      eq: (c: string, v: unknown) => (eqs.push([c, v]), elo),
      in: (c: string, v: unknown[]) => (ins.push([c, v]), elo),
      maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve({ data: linhas(), error: null }).then(ok, falha),
    };
    return elo;
  };
  vi.mocked(createClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "u-1" } }, error: null }) },
    from,
  } as never);
  return lidas;
}

function banco(donoPessoal: boolean): Record<string, Linha[]> {
  return {
    crm_leads: [{ id: LEAD, organization_id: ORG, contact_id: DONO }],
    contacts: [
      { id: DONO, organization_id: ORG, is_personal: donoPessoal, name: "Dono", display_name: null, is_merged_into: null, is_anonymized: false, phone_number: "+5511900000001" },
      { id: VIZINHA, organization_id: ORG, is_personal: true, name: "Vizinha", display_name: null, is_merged_into: null, is_anonymized: false, phone_number: "+5511900000002" },
      { id: PARCEIRO, organization_id: ORG, is_personal: false, name: "Parceiro", display_name: null, is_merged_into: null, is_anonymized: false, phone_number: "+5511900000003" },
    ],
    crm_lead_links: [VIZINHA, PARCEIRO].map((target_id) => ({
      organization_id: ORG,
      lead_id: LEAD,
      target_kind: "contact",
      target_id,
      link_kind: "related",
      metadata: null,
    })),
    crm_lead_activities: [{ id: "atv-1", lead_id: LEAD, organization_id: ORG, type: "note", performed_at: "2026-11-01T00:00:00.000Z" }],
    conversations: [],
  };
}

const params = { params: Promise.resolve({ id: LEAD }) };

beforeEach(() => vi.clearAllMocks());

describe("GET /leads/[id]/timeline", () => {
  it("negócio de pessoal: 404 e as atividades não são lidas", async () => {
    const lidas = montar(banco(true));
    const { GET } = await import("@/app/api/v1/leads/[id]/timeline/route");
    const res = await GET(new NextRequest(`http://localhost/api/v1/leads/${LEAD}/timeline`), params);
    expect(res.status).toBe(404);
    expect(lidas).not.toContain("crm_lead_activities");
  });

  it("controle: negócio comum devolve as atividades", async () => {
    montar(banco(false));
    const { GET } = await import("@/app/api/v1/leads/[id]/timeline/route");
    const res = await GET(new NextRequest(`http://localhost/api/v1/leads/${LEAD}/timeline`), params);
    expect(res.status).toBe(200);
    const corpo = (await res.json()) as { data: { id: string }[] };
    expect(corpo.data.map((a) => a.id)).toEqual(["atv-1"]);
  });
});

describe("GET /leads/[id]/contatos-relacionados", () => {
  it("negócio de pessoal: 404 e os vínculos não são lidos", async () => {
    const lidas = montar(banco(true));
    const { GET } = await import("@/app/api/v1/leads/[id]/contatos-relacionados/route");
    const res = await GET(new NextRequest(`http://localhost/api/v1/leads/${LEAD}/contatos-relacionados`), params);
    expect(res.status).toBe(404);
    expect(lidas).not.toContain("crm_lead_links");
  });

  it("negócio comum: a pessoa pessoal sai da lista, a comum fica", async () => {
    montar(banco(false));
    const { GET } = await import("@/app/api/v1/leads/[id]/contatos-relacionados/route");
    const res = await GET(new NextRequest(`http://localhost/api/v1/leads/${LEAD}/contatos-relacionados`), params);
    expect(res.status).toBe(200);
    const corpo = (await res.json()) as { data: { contact_id: string; telefone?: string }[] };
    expect(corpo.data.map((p) => p.contact_id)).toEqual([PARCEIRO]);
    expect(JSON.stringify(corpo)).not.toContain("+5511900000002");
  });
});
