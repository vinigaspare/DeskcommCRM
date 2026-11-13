/**
 * Lote 6: a empresa anonimizada inteira é lápide sem operação.
 *
 * As portas que não passam por canal nem por fonte de captação também recusam:
 * o aviso de ligação da API4COM e o Lead Ads da Meta respondem 200 sem gravar
 * nada da empresa `redacted`. A empresa SUSPENSA continua recebendo (D-11 de
 * `lib/organizacao/operante.ts`), e é o controle de cada caso.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Aviso from "@/lib/voice/api4com/aviso";

const h = vi.hoisted(() => {
  process.env.API4COM_WEBHOOK_SECRET ??= "segredo-de-teste-lote6";
  return {
    status: "redacted",
    aplicar: vi.fn(async () => "aplicado"),
    lerCredencialDeLeitura: vi.fn(async () => ({ ok: false })),
    lerCredencial: vi.fn(async () => ({ ok: false })),
  };
});

const ORG = "fb620000-0000-4000-8000-000000000211";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/channels/site/http", () => ({ passouDoLimite: vi.fn(async () => false) }));
vi.mock("@/lib/voice/api4com/aviso", async (original) => ({
  ...(await original<typeof Aviso>()),
  aplicarAvisoDaApi4com: h.aplicar,
}));
vi.mock("@/lib/channels/meta/app", () => ({ appDaMeta: async () => ({ appSecret: "s", verifyToken: "v" }) }));
vi.mock("@/lib/channels/meta/webhook", () => ({ verifyMetaSignature: () => true, verificationChallenge: () => null }));
vi.mock("@/lib/plataformas-de-anuncio/credenciais-de-leitura", () => ({ lerCredencialDeLeitura: h.lerCredencialDeLeitura }));
vi.mock("@/lib/plataformas-de-anuncio/credenciais", () => ({ lerCredencial: h.lerCredencial }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        maybeSingle: async () => ({
          data:
            tabela === "organizations"
              ? { status: h.status }
              : tabela === "webhook_sources"
                ? { id: "fonte", organization_id: ORG, path_token: "tok", secret_encrypted: null }
                : null,
          error: null,
        }),
      };
      return b;
    },
  }),
}));

import { POST as avisoDaApi4com } from "@/app/api/v1/webhooks/api4com/[segredo]/route";
import { POST as leadAds } from "@/app/api/v1/webhooks/meta-lead-ads/route";

beforeEach(() => {
  vi.clearAllMocks();
});

const chamarApi4com = () =>
  avisoDaApi4com(
    new NextRequest("http://localhost/api/v1/webhooks/api4com/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        eventType: "channel-hangup",
        id: "aviso-1",
        metadata: { gateway: "nautilus", empresa: ORG, ligacao: "fb620000-0000-4000-8000-000000000212" },
      }),
    }),
    { params: Promise.resolve({ segredo: process.env.API4COM_WEBHOOK_SECRET as string }) },
  );

const chamarLeadAds = () =>
  leadAds(
    new NextRequest("http://localhost/api/v1/webhooks/meta-lead-ads", {
      method: "POST",
      body: JSON.stringify({ object: "page", entry: [{ id: "111", changes: [{ field: "leadgen", value: { leadgen_id: "222", page_id: "111" } }] }] }),
    }),
  );

describe("aviso da API4COM", () => {
  it("empresa anonimizada: 200 sem aplicar o aviso", async () => {
    h.status = "redacted";
    const r = await chamarApi4com();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ data: { desfecho: "empresa_anonimizada" } });
    expect(h.aplicar).not.toHaveBeenCalled();
  });
  it("controle: empresa suspensa segue aplicando", async () => {
    h.status = "suspended";
    const r = await chamarApi4com();
    expect(r.status).toBe(200);
    expect(h.aplicar).toHaveBeenCalledTimes(1);
  });
});

describe("Lead Ads da Meta", () => {
  it("empresa anonimizada: o lead nem é lido", async () => {
    h.status = "redacted";
    const r = await chamarLeadAds();
    const corpo = (await r.json()) as { data: { desfechos: Array<{ resultado: string }> } };
    expect(corpo.data.desfechos).toEqual([{ leadgen_id: "222", resultado: "empresa_anonimizada" }]);
    expect(h.lerCredencialDeLeitura).not.toHaveBeenCalled();
  });
  it("controle: empresa suspensa segue para a leitura do lead", async () => {
    h.status = "suspended";
    await chamarLeadAds();
    expect(h.lerCredencialDeLeitura).toHaveBeenCalledTimes(1);
  });
});
