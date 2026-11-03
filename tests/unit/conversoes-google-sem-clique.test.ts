/**
 * Google mais completo (Nautilus 5.6).
 *
 * Modos de falha vigiados: e-mail saindo em claro ou com outra normalização
 * (não casa), consentimento inventado, lead do Google sem `gclid` perdido em
 * silêncio, tráfego orgânico com `utm_source=google` virando conversão, e o
 * envio sem identidade nenhuma indo à rede.
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EventRow } from "@/lib/event-log/dispatcher";
import { enviarDataManager, montarEvento } from "@/lib/plataformas-de-anuncio/google/data-manager";
import { emailCriptografado } from "@/lib/plataformas-de-anuncio/google/telefone";
import type { ConversaoOffline, CredencialDeConversao } from "@/lib/plataformas-de-anuncio/types";

const mocks = vi.hoisted(() => ({
  enviar: vi.fn(),
  admin: vi.fn(),
  atribuicao: vi.fn(),
  credencial: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/conversoes/leitura-da-atribuicao", () => ({ lerAtribuicao: mocks.atribuicao }));
vi.mock("@/lib/plataformas-de-anuncio/credenciais", () => ({ lerCredencial: mocks.credencial }));
vi.mock("@/lib/plataformas-de-anuncio/registry", () => ({
  ehPlataformaConhecida: (p: string) => ["google_ads", "meta_ads", "tiktok_ads"].includes(p),
  transporteDe: () => ({ enviar: mocks.enviar }),
}));

const { conversaoDeVendaHandler } = await import("@/lib/conversoes/envio.handler");
const { lerAtribuicao: lerAtribuicaoDeVerdade } = await vi.importActual<
  typeof import("@/lib/conversoes/leitura-da-atribuicao")
>("@/lib/conversoes/leitura-da-atribuicao");

const h = (v: string) => createHash("sha256").update(v).digest("hex");

const credencial = (enviarTelefone: boolean): CredencialDeConversao => ({
  datasetId: "",
  accessToken: "",
  testEventCode: null,
  google: {
    api: "data_manager",
    refreshToken: "r",
    customerId: "123-456-7890",
    loginCustomerId: null,
    conversionActionId: "99",
    enviarTelefone,
  },
});

const conversao = (extra: Partial<ConversaoOffline> = {}): ConversaoOffline => ({
  organizationId: "org",
  leadId: "lead",
  evento: "Purchase",
  eventoId: "lead:Purchase",
  ocorridoEm: new Date("2026-11-02T10:00:00Z"),
  cliqueDeOrigem: "",
  telefone: "5511988887777",
  valorCentavos: 100_00,
  moeda: "BRL",
  cliente: {
    idExterno: "contato",
    email: "Maria.Silva@Gmail.com",
    nome: null,
    cidade: null,
    estado: null,
    cep: null,
    ip: null,
    navegador: null,
  },
  ...extra,
});

describe("o e-mail no formato do Google", () => {
  it("minúsculas, sem espaço e, no Gmail, sem os pontos antes do @", () => {
    expect(emailCriptografado(" Maria.Silva@Gmail.com ")).toBe(h("mariasilva@gmail.com"));
    expect(emailCriptografado("joao.souza@empresa.com.br")).toBe(h("joao.souza@empresa.com.br"));
    expect(emailCriptografado("sem-arroba")).toBeNull();
  });
});

describe("conversão otimizada para leads (sem gclid)", () => {
  it("sai com telefone e e-mail em hash, sem identificador de clique", () => {
    const e = montarEvento(credencial(true), conversao()).events[0]!;
    expect(e).not.toHaveProperty("adIdentifiers");
    expect(e).toMatchObject({
      userData: {
        userIdentifiers: [
          { phoneNumber: h("+5511988887777") },
          { emailAddress: h("mariasilva@gmail.com") },
        ],
      },
    });
  });

  it("consentimento: GRANTED só quando o site disse que a pessoa aceitou", () => {
    expect(montarEvento(credencial(true), conversao()).events[0]).not.toHaveProperty("consent");
    expect(
      montarEvento(credencial(true), conversao({ consentimento: "aceito" })).events[0],
    ).toMatchObject({ consent: { adUserData: "CONSENT_GRANTED" } });
  });

  it("sem clique e sem dados liberados: recusa sem ir à rede", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const r = await enviarDataManager(credencial(false), conversao());
    expect(r.tipo).toBe("permanente");
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("com clique, o e-mail só vai quando a organização ligou o envio dos dados", () => {
    const comClique = conversao({ identificadoresGoogle: { gclid: "g1" } });
    expect(montarEvento(credencial(false), comClique).events[0]).not.toHaveProperty("userData");
    expect(montarEvento(credencial(true), comClique).events[0]).toMatchObject({
      adIdentifiers: { gclid: "g1" },
    });
  });
});

describe("a venda do lead do Google sem clique", () => {
  const row: EventRow = {
    id: "e",
    entity_id: "lead",
    entity_kind: "crm_lead",
    organization_id: "org",
    event_type: "lead.won",
    payload: {},
    metadata: {},
    attempts: 0,
    consumed_by: [],
    created_at: "2026-11-02T10:00:00.000Z",
  };
  let registros: Record<string, Record<string, unknown>>;

  beforeEach(() => {
    vi.clearAllMocks();
    registros = {};
    mocks.atribuicao.mockResolvedValue({
      temAtribuicao: true,
      atribuicao: { plataforma: "google_ads", cliqueDeOrigem: "", telefone: "5511988887777" },
    });
    mocks.enviar.mockResolvedValue({ tipo: "ok" });
    mocks.admin.mockReturnValue({
      from: (tabela: string) => {
        const filtros: Record<string, unknown> = {};
        const q = {
          select: () => q,
          eq: (k: string, v: unknown) => {
            filtros[k] = v;
            return q;
          },
          maybeSingle: async () => ({
            data:
              tabela === "ad_conversion_dispatches"
                ? (registros[String(filtros.event_name)] ?? null)
                : {
                    id: "lead",
                    status: "won",
                    value_cents: 500_00,
                    currency: "BRL",
                    closed_at: "2026-11-02T09:00:00Z",
                    contact_id: "contato",
                  },
            error: null,
          }),
          upsert: async (d: Record<string, unknown>) => {
            registros[String(d.event_name)] = { ...registros[String(d.event_name)], ...d };
            return { error: null };
          },
        };
        return q;
      },
    });
  });

  it("sem o envio de dados ligado: pendência que diz o que ligar, nada sai", async () => {
    mocks.credencial.mockResolvedValue({ ok: true, credencial: credencial(false) });
    const r = await conversaoDeVendaHandler.handle(row);
    expect(r.detail).toBe("google_sem_dados_do_cliente");
    expect(registros.Purchase).toMatchObject({ status: "skipped", reason: "google_sem_dados_do_cliente" });
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it("com o envio de dados ligado: a venda vai", async () => {
    mocks.credencial.mockResolvedValue({ ok: true, credencial: credencial(true) });
    const r = await conversaoDeVendaHandler.handle(row);
    expect(r.status).toBe("ok");
    expect(mocks.enviar).toHaveBeenCalledOnce();
  });
});

describe("quem chegou pela UTM do Google sem clique", () => {
  function contato(sourceMetadata: Record<string, unknown>) {
    return {
      from: () => {
        const q = {
          select: () => q,
          eq: () => q,
          not: () => q,
          order: () => q,
          limit: () => q,
          maybeSingle: async () => ({
            data: { phone_number: "+55 11 98888-7777", source_metadata: sourceMetadata, email: "a@b.com" },
            error: null,
          }),
        };
        return q;
      },
    };
  }

  it("utm_source=google com mídia paga vira atribuição do Google sem clique", async () => {
    const r = await lerAtribuicaoDeVerdade(
      contato({ ad_platform: "site", utm_source: "google", utm_medium: "cpc" }) as never,
      "org",
      "contato",
    );
    expect(r).toMatchObject({
      temAtribuicao: true,
      atribuicao: { plataforma: "google_ads", cliqueDeOrigem: "", telefone: "5511988887777" },
    });
  });

  it("utm_source=google sem mídia paga (orgânico) não vai para o Google", async () => {
    const r = await lerAtribuicaoDeVerdade(
      contato({ ad_platform: "site", utm_source: "google", utm_medium: "organic" }) as never,
      "org",
      "contato",
    );
    expect(r).toMatchObject({ temAtribuicao: false });
  });

  it("o consentimento aceito no site acompanha a atribuição", async () => {
    const r = await lerAtribuicaoDeVerdade(
      contato({
        ad_platform: "site",
        utm_source: "google",
        utm_medium: "cpc",
        rastreio_consentimento: "aceito",
      }) as never,
      "org",
      "contato",
    );
    expect(r).toMatchObject({ atribuicao: { consentimento: "aceito" } });
  });
});
