import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O `external_id` do webhook de entrada é de cada FONTE (item 26 do lote 5).
 *
 * Duas integrações da mesma empresa podem mandar o mesmo id sem que uma alcance
 * o card da outra: o envio da fonte 1 com um id que só a fonte 2 usou abre o
 * card dele, em vez de ser tratado como reenvio do card da fonte 2. O reenvio da
 * própria fonte e o card legado sem fonte continuam respondendo pelo id.
 *
 * O dublê aplica os filtros `eq`/`is` de verdade em `crm_leads`: é a pergunta
 * que a rota faz ao banco que está em jogo.
 */
const h = vi.hoisted(() => ({
  cards: [] as Array<Record<string, unknown>>,
  criarLead: vi.fn(async (..._args: unknown[]) => ({ id: "lead-novo" })),
}));

const ORG = "11111111-1111-1111-1111-111111111111";
const TOKEN = "token-da-fonte-um-0001";

const FONTE = {
  id: "fonte-1",
  name: "Loja",
  organization_id: ORG,
  secret_encrypted: null,
  default_pipeline_id: "pipe-1",
  default_stage_id: "stage-1",
  field_map: {},
  form_fields: [],
  redirect_to: null,
  is_active: true,
  authorize_ai_on_capture: false,
  update_existing_lead_on_capture: false,
};

function cadeia(tabela: string): unknown {
  const filtros: Array<(l: Record<string, unknown>) => boolean> = [];
  let um = false;
  const resposta = () => {
    if (tabela === "webhook_sources") return { data: FONTE, error: null };
    if (tabela !== "crm_leads") return { data: null, error: null };
    const achados = h.cards.filter((c) => filtros.every((f) => f(c)));
    return { data: um ? (achados[0] ?? null) : achados, error: null };
  };
  const proxy: unknown = new Proxy(() => undefined, {
    get(_alvo, prop) {
      if (prop === "then") return (ok: (v: unknown) => unknown) => ok(resposta());
      if (prop === "eq") {
        return (c: string, v: unknown) => {
          filtros.push((l) => l[c] === v);
          return proxy;
        };
      }
      if (prop === "is") {
        return (c: string, v: unknown) => {
          filtros.push((l) => (l[c] ?? null) === v);
          return proxy;
        };
      }
      if (prop === "maybeSingle" || prop === "single") {
        return () => {
          um = true;
          return proxy;
        };
      }
      return () => proxy;
    },
  });
  return proxy;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: cadeia, rpc: async () => ({ data: null, error: null }) }),
}));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/dev/kick-local-pipeline", () => ({ kickLocalPipeline: async () => undefined }));
vi.mock("@/lib/webhooks/captacao", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  registrarCaptacao: vi.fn(async () => undefined),
}));
vi.mock("@/app/api/v1/leads/_handler", () => ({
  createLeadHandler: h.criarLead,
  updateLeadHandler: vi.fn(async () => ({ id: "lead-1" })),
  moveLeadHandler: vi.fn(async () => ({ id: "lead-1" })),
}));

import { POST } from "@/app/api/v1/webhooks/in/[token]/route";

function card(extra: Record<string, unknown>) {
  return {
    id: "card",
    organization_id: ORG,
    source: "webhook",
    external_id: "pedido-42",
    contact_id: null,
    title: "Joana",
    custom_fields: {},
    pipeline_id: "pipe-1",
    stage_id: "stage-1",
    ...extra,
  };
}

async function enviar(): Promise<Response> {
  const req = new NextRequest(`http://localhost/api/v1/webhooks/in/${TOKEN}`, {
    method: "POST",
    body: JSON.stringify({ external_id: "pedido-42", nome: "Joana" }),
    headers: { "content-type": "application/json" },
  });
  return POST(req, { params: Promise.resolve({ token: TOKEN }) });
}

beforeEach(() => {
  h.cards.length = 0;
  h.criarLead.mockClear();
});

describe("o external_id é de cada fonte", () => {
  it("o card de OUTRA fonte com o mesmo id não é achado: o envio abre o card dele", async () => {
    h.cards.push(card({ id: "card-da-fonte-2", webhook_source_id: "fonte-2" }));
    const r = await enviar();
    expect(r.status).toBe(200);
    expect(h.criarLead).toHaveBeenCalledTimes(1);
    expect(await r.json()).toEqual({ data: { lead_id: "lead-novo" } });
  });

  it("controle: o reenvio da PRÓPRIA fonte continua idempotente", async () => {
    h.cards.push(card({ id: "card-da-fonte-1", webhook_source_id: "fonte-1" }));
    const r = await enviar();
    expect(h.criarLead).not.toHaveBeenCalled();
    expect(await r.json()).toEqual({ data: { lead_id: "card-da-fonte-1" } });
  });

  it("controle: o card legado sem fonte ainda responde pelo id", async () => {
    h.cards.push(card({ id: "card-legado", webhook_source_id: null }));
    const r = await enviar();
    expect(h.criarLead).not.toHaveBeenCalled();
    expect(await r.json()).toEqual({ data: { lead_id: "card-legado" } });
  });
});
