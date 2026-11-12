import { createHmac } from "node:crypto";

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Envio sem assinatura não carimba atribuição de anúncio em contato que já
 * existia (item 27 do lote 5, decisão do dono).
 *
 * A régua é a mesma do consentimento do rastreio: o telefone do corpo é escolha
 * de quem posta, e o clique carimbado no contato segue para as plataformas de
 * anúncio em nome dele. Então, sobre contato que já existia, só o envio de fonte
 * com segredo (assinatura conferida) carimba; o contato que o próprio envio criou
 * continua recebendo a atribuição, como sempre. O toque do envio continua, sem os
 * identificadores de clique.
 */
const h = vi.hoisted(() => ({
  rpc: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  toques: [] as Array<Record<string, unknown>>,
  contatoExistente: null as { id: string; name: string | null } | null,
  segredo: null as string | null,
}));

const ORG = "11111111-1111-1111-1111-111111111111";
const CONTATO = "33333333-3333-3333-3333-333333333333";
const TOKEN = "token-do-formulario-0001";

function fonte() {
  return {
    id: "fonte-1",
    name: "Formulário do site",
    organization_id: ORG,
    secret_encrypted: h.segredo ? "\\xcifrado" : null,
    default_pipeline_id: "pipe-1",
    default_stage_id: "stage-1",
    field_map: {},
    form_fields: [],
    redirect_to: null,
    is_active: true,
    authorize_ai_on_capture: false,
    update_existing_lead_on_capture: false,
  };
}

function cadeia(tabela: string): unknown {
  const resposta = () => {
    if (tabela === "webhook_sources") return { data: fonte(), error: null };
    if (tabela === "contacts") return { data: { id: CONTATO }, error: null };
    return { data: null, error: null };
  };
  const proxy: unknown = new Proxy(() => undefined, {
    get(_alvo, prop) {
      if (prop === "then") return (ok: (v: unknown) => unknown) => ok(resposta());
      if (prop === "upsert" && tabela === "contact_touches") {
        return (valores: Record<string, unknown>) => {
          h.toques.push(valores);
          return proxy;
        };
      }
      return () => proxy;
    },
  });
  return proxy;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => cadeia(tabela),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      h.rpc.push({ fn, args });
      return { data: null, error: null };
    },
  }),
}));
vi.mock("@/lib/webhooks/secrets", () => ({ decryptWebhookSecret: async () => h.segredo }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/leads/activity-emitter", () => ({ emitLeadActivity: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/dev/kick-local-pipeline", () => ({ kickLocalPipeline: async () => undefined }));
vi.mock("@/lib/channels/contato-por-telefone", () => ({
  encontrarContatoPorTelefoneComNome: async () => h.contatoExistente,
}));
vi.mock("@/lib/webhooks/captacao", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  registrarCaptacao: vi.fn(async () => undefined),
}));
vi.mock("@/app/api/v1/leads/_handler", () => ({
  createLeadHandler: vi.fn(async () => ({ id: "lead-1" })),
  updateLeadHandler: vi.fn(async () => ({ id: "lead-1" })),
  moveLeadHandler: vi.fn(async () => ({ id: "lead-1" })),
}));

import { POST } from "@/app/api/v1/webhooks/in/[token]/route";

/** Envio do Elementor com o clique do anúncio como campo escondido. */
const ENVIO = {
  "form[id]": "57e8a20",
  "form[name]": "form conversao",
  "fields[name][id]": "name",
  "fields[name][type]": "text",
  "fields[name][value]": "Maria Teste",
  "fields[Telefone][id]": "Telefone",
  "fields[Telefone][type]": "tel",
  "fields[Telefone][value]": "11 98888-7777",
  "fields[fbclid][id]": "fbclid",
  "fields[fbclid][type]": "hidden",
  "fields[fbclid][value]": "IwAR-clique-1",
};

function capturar(): Promise<Response> {
  const corpo = JSON.stringify(ENVIO);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (h.segredo) headers["x-deskcomm-signature"] = createHmac("sha256", h.segredo).update(corpo).digest("hex");
  const req = new NextRequest(`http://localhost/api/v1/webhooks/in/${TOKEN}`, { method: "POST", body: corpo, headers });
  return POST(req, { params: Promise.resolve({ token: TOKEN }) });
}

const estampas = () => h.rpc.filter((c) => c.fn === "fn_estampar_atribuicao_de_anuncio");

beforeEach(() => {
  h.rpc.length = 0;
  h.toques.length = 0;
  h.contatoExistente = null;
  h.segredo = null;
});

describe("atribuição de anúncio pelo envio de formulário", () => {
  it("contato que JÁ existia, envio sem assinatura: nada carimbado, e o toque vai sem o clique", async () => {
    h.contatoExistente = { id: CONTATO, name: "Maria" };
    const r = await capturar();
    expect(r.status).toBe(200);
    expect(estampas()).toHaveLength(0);
    expect(h.toques).toHaveLength(1);
    expect(h.toques[0]).toMatchObject({ contact_id: CONTATO, canal: "formulario" });
    expect(JSON.stringify(h.toques[0])).not.toContain("IwAR-clique-1");
  });

  it("contato que JÁ existia, fonte com segredo e assinatura conferida: carimba", async () => {
    h.contatoExistente = { id: CONTATO, name: "Maria" };
    h.segredo = "segredo-da-fonte-de-teste";
    const r = await capturar();
    expect(r.status).toBe(200);
    expect(estampas()).toHaveLength(1);
    expect((estampas()[0]!.args.p_metadata as Record<string, unknown>).ad_source_id).toBe("IwAR-clique-1");
    expect(JSON.stringify(h.toques)).toContain("IwAR-clique-1");
  });

  it("contato que o próprio envio criou, sem assinatura: carimba como sempre", async () => {
    const r = await capturar();
    expect(r.status).toBe(200);
    expect(estampas()).toHaveLength(1);
    expect(estampas()[0]!.args.p_contact).toBe(CONTATO);
  });
});
