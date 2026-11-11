import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { POST } from "./route";

/**
 * POST /api/v1/leads/[id]/reactivation — aceitar a retomada agenda o envio.
 *
 * `cron_jobs` é escrita só do servidor (migration 9959): o agendador copia a
 * linha para a fila de turnos, que manda WhatsApp. A rota segue decidindo pela
 * sessão (a proposta, o negócio), mas o agendamento sai pela chave de serviço,
 * com a organização da sessão validada e o payload montado no servidor. O
 * cliente da sessão não toca em `cron_jobs`.
 */

const ORG = "fa410000-0000-4000-8000-000000000001";
const LEAD = "fa410000-6666-4000-8000-000000000001";
const CONTATO = "fa410000-3333-4000-8000-000000000001";
const PROPOSTA = "fa410000-7777-4000-8000-000000000001";

vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => ({
    ok: true,
    user: { id: "fa410000-1111-4000-8000-000000000001", idioma: "pt-BR" },
    org: { orgId: "fa410000-0000-4000-8000-000000000001", role: "agent" },
  })),
}));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/leads/activity-emitter", () => ({ emitLeadActivity: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/leads/activity-write-failure", () => ({ registraFalhaDeAtividade: vi.fn(async () => {}) }));

type Linha = Record<string, unknown>;

interface Chamada {
  tabela: string;
  operacao: "select" | "insert" | "update";
  filtros: Array<[string, unknown]>;
  valores?: Linha;
}

/** Dublê que anota cada tabela tocada, com operação e filtros. */
function clienteFalso(chamadas: Chamada[], respostas: (c: Chamada) => unknown) {
  return {
    from(tabela: string) {
      const chamada: Chamada = { tabela, operacao: "select", filtros: [] };
      chamadas.push(chamada);
      const q = {
        select: () => q,
        update: (v: Linha) => {
          chamada.operacao = "update";
          chamada.valores = v;
          return q;
        },
        insert: async (v: Linha) => {
          chamada.operacao = "insert";
          chamada.valores = v;
          return { data: null, error: null };
        },
        eq: (c: string, v: unknown) => {
          chamada.filtros.push([c, v]);
          return q;
        },
        gt: () => q,
        maybeSingle: async () => ({ data: respostas(chamada), error: null }),
      };
      return q;
    },
  };
}

let daSessao: Chamada[];
let doServidor: Chamada[];

beforeEach(() => {
  vi.clearAllMocks();
  daSessao = [];
  doServidor = [];
  vi.mocked(createClient).mockResolvedValue(
    clienteFalso(daSessao, (c) => {
      if (c.tabela === "crm_lead_reactivations") return { id: PROPOSTA, expires_at: null };
      if (c.tabela === "crm_leads") return { contact_id: CONTATO };
      return null;
    }) as unknown as SupabaseClient,
  );
  vi.mocked(createAdminClient).mockReturnValue(
    clienteFalso(doServidor, () => null) as unknown as SupabaseClient,
  );
});

function req(decision: "accept" | "dismiss"): NextRequest {
  return new NextRequest(`http://localhost/api/v1/leads/${LEAD}/reactivation`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ decision, proposal_id: PROPOSTA }),
  });
}
const params = { params: Promise.resolve({ id: LEAD }) };

describe("a retomada aceita agenda o envio pelo servidor", () => {
  it("o agendamento sai pela chave de serviço, com a organização da sessão e o payload do servidor", async () => {
    const res = await POST(req("accept"), params);
    expect(res.status).toBe(200);
    expect((await res.json()).data.envio_agendado).toBe(true);

    const insert = doServidor.find((c) => c.tabela === "cron_jobs" && c.operacao === "insert");
    expect(insert?.valores).toMatchObject({
      organization_id: ORG,
      contact_id: CONTATO,
      kind: "at",
      job_kind: "followup_turn",
      payload: { source: "reactivation", proposal_id: PROPOSTA },
    });
    // A conferência de "já tem follow-up pendente" filtra a organização à mão.
    const conferencia = doServidor.find((c) => c.tabela === "cron_jobs" && c.operacao === "select");
    expect(conferencia?.filtros).toContainEqual(["organization_id", ORG]);
  });

  it("o cliente da sessão não toca em cron_jobs", async () => {
    await POST(req("accept"), params);
    expect(daSessao.map((c) => c.tabela)).not.toContain("cron_jobs");
    // O negócio é lido pela sessão, dentro da organização da sessão.
    const negocio = daSessao.find((c) => c.tabela === "crm_leads");
    expect(negocio?.filtros).toContainEqual(["organization_id", ORG]);
  });

  it("recusar não agenda nada", async () => {
    const res = await POST(req("dismiss"), params);
    expect(res.status).toBe(200);
    expect([...daSessao, ...doServidor].map((c) => c.tabela)).not.toContain("cron_jobs");
  });
});
