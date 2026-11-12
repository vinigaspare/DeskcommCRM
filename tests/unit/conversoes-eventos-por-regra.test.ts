/**
 * "Eventos para as plataformas" (Nautilus, Bloco 5 telas, 9922).
 *
 * O consumidor único de regras substituiu os de etapa da Meta (0524) e do
 * Google (0436). Os modos de falha que este arquivo vigia:
 *  - fato com regra ligada e NADA sai, ou sai para a plataforma errada;
 *  - o lead de uma plataforma indo para outra, ou plataforma desligada na regra
 *    recebendo o evento;
 *  - a mesma regra enviada duas vezes para o mesmo negócio, ou o histórico
 *    despejado ao ligar a regra;
 *  - o reenvio usando a regra de agora em vez do retrato;
 *  - valor inventado (zero, ou o do negócio quando a regra não pediu);
 *  - "primeira resposta" contando a centésima mensagem de um negócio antigo;
 *  - regra migrada (chave antiga) reenviando o que já foi.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { conversaoDeVendaHandler } from "@/lib/conversoes/envio.handler";
import { conversaoPorRegraHandler } from "@/lib/conversoes/regras.handler";
import {
  EVENTOS_DA_META_NA_CONVERSA,
  regrasQueDisparam,
  valorDaRegra,
  type RegraDeEvento,
} from "@/lib/conversoes/regras-de-evento";
import type { EventRow } from "@/lib/event-log/dispatcher";
import {
  EVENTOS_NA_CONVERSA,
  transporteMeta,
} from "@/lib/plataformas-de-anuncio/meta/conversions";

const mocks = vi.hoisted(() => ({
  enviar: vi.fn(),
  consultar: vi.fn(),
  admin: vi.fn(),
  atribuicao: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/conversoes/leitura-da-atribuicao", () => ({ lerAtribuicao: mocks.atribuicao }));
vi.mock("@/lib/plataformas-de-anuncio/credenciais", () => ({
  lerCredencial: async () => ({
    ok: true,
    credencial: {
      datasetId: "1",
      accessToken: "t",
      testEventCode: null,
      google: { conversionActionId: "compra", api: "data_manager" },
    },
  }),
}));
vi.mock("@/lib/plataformas-de-anuncio/registry", () => ({
  ehPlataformaConhecida: (p: string) => ["google_ads", "meta_ads", "tiktok_ads"].includes(p),
  transporteDe: () => ({ enviar: mocks.enviar, consultar: mocks.consultar }),
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const LEAD = "22222222-2222-4222-8222-222222222222";
const CONTATO = "33333333-3333-4333-8333-333333333333";
const ETAPA = "44444444-4444-4444-8444-444444444444";
const REGRA = "55555555-5555-4555-8555-555555555555";
const CONVERSA = "66666666-6666-4666-8666-666666666666";
const MENSAGEM = "77777777-7777-4777-8777-777777777777";
const AGENDA = "88888888-8888-4888-8888-888888888888";
const CHAVE = `Regra:${REGRA}`;
const AGORA = "2026-11-02T12:00:00.000Z";

type Linha = Record<string, unknown>;
let banco: Record<string, Linha[]>;
let contagem: number;

/** Banco de mentira que filtra por `eq`: cada consulta vê só o que casaria no banco. */
function fakeAdmin() {
  return {
    from(tabela: string) {
      const filtros: Array<[string, unknown]> = [];
      let cabecalho = false;
      const linhas = () =>
        (banco[tabela] ?? []).filter((l) => filtros.every(([k, v]) => l[k] === v));
      const q = {
        select: (_c?: string, opts?: { head?: boolean }) => {
          cabecalho = Boolean(opts?.head);
          return q;
        },
        eq: (k: string, v: unknown) => {
          filtros.push([k, v]);
          return q;
        },
        neq: () => q,
        gte: () => q,
        lt: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
        then: (ok: (r: unknown) => unknown) =>
          Promise.resolve(
            cabecalho ? { count: contagem, error: null } : { data: linhas(), error: null },
          ).then(ok),
        upsert: async (valores: Linha) => {
          const lista = (banco[tabela] ??= []);
          const i = lista.findIndex(
            (l) => l.lead_id === valores.lead_id && l.event_name === valores.event_name,
          );
          if (i >= 0) lista[i] = { ...lista[i], ...valores };
          else lista.push({ ...valores });
          return { error: null };
        },
      };
      return q;
    },
  };
}

function regra(extra: Linha = {}): Linha {
  return {
    id: REGRA,
    organization_id: ORG,
    name: "Orçamento",
    trigger: "etapa",
    stage_id: ETAPA,
    tag: null,
    event_name: CHAVE,
    channel: "todos",
    value_mode: "nenhum",
    value_cents: null,
    currency: "BRL",
    meta_enabled: true,
    meta_event: "InitiateCheckout",
    google_enabled: true,
    google_action_id: "42",
    google_action_label: "Orçamento",
    tiktok_enabled: false,
    tiktok_event: null,
    enabled: true,
    configured_at: "2026-11-01T00:00:00Z",
    ...extra,
  };
}

function evento(extra: Partial<EventRow> = {}): EventRow {
  return {
    id: "evt",
    organization_id: ORG,
    event_type: "lead.stage_changed",
    entity_kind: "crm_lead",
    entity_id: LEAD,
    payload: { to_stage_id: ETAPA },
    metadata: {},
    consumed_by: [],
    attempts: 0,
    created_at: AGORA,
    ...extra,
  };
}

const daMeta = { plataforma: "meta_ads", cliqueDeOrigem: "", telefone: "5511988887777" };
const doGoogle = {
  plataforma: "google_ads",
  cliqueDeOrigem: "gclid-1",
  telefone: null,
  identificadoresGoogle: { gclid: "gclid-1" },
};

const livro = () => banco.ad_conversion_dispatches ?? [];

beforeEach(() => {
  vi.clearAllMocks();
  contagem = 0;
  banco = {
    ad_event_rules: [regra()],
    crm_stages: [{ id: ETAPA, organization_id: ORG, is_won: false, is_lost: false }],
    crm_leads: [
      {
        id: LEAD,
        organization_id: ORG,
        status: "open",
        value_cents: 1500_00,
        currency: "BRL",
        closed_at: null,
        contact_id: CONTATO,
        created_at: "2026-11-01T10:00:00Z",
        // O negócio ESTÁ na etapa do evento: o consumidor relê o fato antes de enviar.
        stage_id: ETAPA,
      },
    ],
    crm_lead_links: [],
    ad_conversion_dispatches: [],
  };
  mocks.admin.mockReturnValue(fakeAdmin());
  mocks.enviar.mockResolvedValue({ tipo: "ok" });
  mocks.atribuicao.mockResolvedValue({ temAtribuicao: true, atribuicao: daMeta });
});

describe("a regra escolhe o evento pela origem do contato", () => {
  it("lead da Meta: sai o evento da Meta, sem valor, e fica o retrato", async () => {
    const r = await conversaoPorRegraHandler.handle(evento());

    expect(r).toMatchObject({ consumer_key: "conversoes.regras", status: "ok" });
    expect(mocks.enviar).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        evento: CHAVE,
        eventoId: `${LEAD}:${CHAVE}`,
        eventoNaPlataforma: "InitiateCheckout",
        valorCentavos: null,
      }),
    );
    expect(livro()[0]).toMatchObject({
      event_name: CHAVE,
      platform: "meta_ads",
      status: "sent",
      meta_event_name: "InitiateCheckout",
      event_occurred_at: AGORA,
      value_cents: null,
    });
  });

  it("lead do Google: sai a ação de conversão da regra", async () => {
    mocks.atribuicao.mockResolvedValue({ temAtribuicao: true, atribuicao: doGoogle });

    await conversaoPorRegraHandler.handle(evento());

    expect(mocks.enviar).toHaveBeenCalledWith(
      expect.objectContaining({ google: expect.objectContaining({ conversionActionId: "42" }) }),
      expect.objectContaining({ evento: CHAVE }),
    );
    expect(livro()[0]).toMatchObject({ platform: "google_ads", google_action_id: "42" });
  });

  it("plataforma desligada na regra não recebe e não deixa linha", async () => {
    banco.ad_event_rules = [regra({ google_enabled: false })];
    mocks.atribuicao.mockResolvedValue({ temAtribuicao: true, atribuicao: doGoogle });

    const r = await conversaoPorRegraHandler.handle(evento());

    expect(r.detail).toBe("regra_sem_esta_plataforma");
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(livro()).toHaveLength(0);
  });

  it("lead do TikTok: sai o nome do TikTok e o retrato vai para platform_event", async () => {
    banco.ad_event_rules = [regra({ tiktok_enabled: true, tiktok_event: "SubmitForm" })];
    mocks.atribuicao.mockResolvedValue({
      temAtribuicao: true,
      atribuicao: { plataforma: "tiktok_ads", cliqueDeOrigem: "ttclid-1", telefone: null },
    });

    await conversaoPorRegraHandler.handle(evento());

    expect(mocks.enviar).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventoNaPlataforma: "SubmitForm" }),
    );
    expect(livro()[0]).toMatchObject({ platform: "tiktok_ads", platform_event: "SubmitForm" });
  });
});

describe("as travas de sempre", () => {
  it("sair e voltar à etapa não envia de novo", async () => {
    await conversaoPorRegraHandler.handle(evento());
    const r = await conversaoPorRegraHandler.handle(evento());
    expect(r.detail).toBe("ja_enviada");
    expect(mocks.enviar).toHaveBeenCalledOnce();
  });

  it("fato anterior a ligar a regra não é despejado", async () => {
    const r = await conversaoPorRegraHandler.handle(evento({ created_at: "2026-10-01T00:00:00Z" }));
    expect(r.detail).toBe("anterior_a_configuracao");
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it("regra desligada, ou outra etapa, fica quieta", async () => {
    banco.ad_event_rules = [regra({ enabled: false })];
    expect((await conversaoPorRegraHandler.handle(evento())).detail).toBe("sem_regra");
    banco.ad_event_rules = [regra()];
    const outra = evento({ payload: { to_stage_id: "99999999-9999-4999-8999-999999999999" } });
    expect((await conversaoPorRegraHandler.handle(outra)).detail).toBe("sem_regra");
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it("etapa fechada ou de outra organização não manda evento de etapa", async () => {
    banco.crm_stages = [];
    expect((await conversaoPorRegraHandler.handle(evento())).detail).toBe("etapa_invalida");
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it("filtro de canal: regra só do WhatsApp não vale para negócio sem conversa", async () => {
    banco.ad_event_rules = [regra({ channel: "whatsapp" })];
    expect((await conversaoPorRegraHandler.handle(evento())).detail).toBe("canal_fora_da_regra");
  });

  it("erro de leitura agenda nova tentativa em vez de autorizar envio", async () => {
    mocks.admin.mockReturnValue({
      from: () => {
        throw new Error("offline");
      },
    });
    expect((await conversaoPorRegraHandler.handle(evento())).status).toBe("retry");
    expect(mocks.enviar).not.toHaveBeenCalled();
  });
});

describe("o valor", () => {
  it("o valor do negócio sai quando a regra pede", async () => {
    banco.ad_event_rules = [regra({ value_mode: "negocio" })];
    await conversaoPorRegraHandler.handle(evento());
    expect(mocks.enviar).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ valorCentavos: 1500_00, moeda: "BRL" }),
    );
    expect(livro()[0]).toMatchObject({ value_cents: 1500_00, currency: "BRL" });
  });

  it("valor fixo da regra, com a moeda da regra", async () => {
    banco.ad_event_rules = [regra({ value_mode: "fixo", value_cents: 200_00, currency: "USD" })];
    await conversaoPorRegraHandler.handle(evento());
    expect(mocks.enviar).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ valorCentavos: 200_00, moeda: "USD" }),
    );
  });

  it("nunca zero: negócio sem valor sai sem valor", () => {
    expect(
      valorDaRegra(
        { modoDeValor: "negocio", valorCentavos: null, moeda: "BRL" },
        { valorCentavos: 0, moeda: "BRL" },
      ),
    ).toBeNull();
    expect(
      valorDaRegra(
        { modoDeValor: "nenhum", valorCentavos: 100, moeda: "BRL" },
        { valorCentavos: 900, moeda: "BRL" },
      ),
    ).toBeNull();
  });
});

describe("os gatilhos novos", () => {
  it("negócio novo dispara a regra de negócio novo", async () => {
    banco.ad_event_rules = [regra({ trigger: "novo_negocio", stage_id: null, meta_event: "Lead" })];
    const r = await conversaoPorRegraHandler.handle(
      evento({ event_type: "lead.created", payload: {} }),
    );
    expect(r.status).toBe("ok");
  });

  it("etiqueta no contato usa o negócio aberto do contato, sem diferença de acento", async () => {
    banco.ad_event_rules = [regra({ trigger: "etiqueta", stage_id: null, tag: "Orçamento" })];
    banco.contacts = [{ id: CONTATO, organization_id: ORG, tags: ["Orçamento"] }];
    const r = await conversaoPorRegraHandler.handle(
      evento({
        event_type: "contact.tag_added",
        entity_kind: "contact",
        entity_id: CONTATO,
        payload: { added_tags: ["orcamento"] },
      }),
    );
    expect(r.status).toBe("ok");
    expect(livro()[0]).toMatchObject({ lead_id: LEAD });
  });

  it("compareceu: o agendamento leva ao negócio do contato", async () => {
    banco.ad_event_rules = [regra({ trigger: "compareceu", stage_id: null, meta_event: "Schedule" })];
    banco.calendar_appointments = [
      { id: AGENDA, organization_id: ORG, contact_id: CONTATO, status: "completed" },
    ];
    const r = await conversaoPorRegraHandler.handle(
      evento({
        event_type: "appointment.completed",
        entity_kind: "calendar_appointment",
        entity_id: AGENDA,
        payload: {},
      }),
    );
    expect(r.status).toBe("ok");
  });

  it("primeira resposta conta só a primeira mensagem da empresa desde o negócio", async () => {
    banco.ad_event_rules = [
      regra({ trigger: "primeira_resposta", stage_id: null, meta_event: "LeadSubmitted" }),
    ];
    banco.crm_lead_links = [
      {
        organization_id: ORG,
        target_kind: "conversation",
        target_id: CONVERSA,
        crm_leads: { id: LEAD, status: "open", created_at: "2026-11-01T10:00:00Z" },
      },
    ];
    banco.messages = [
      { id: MENSAGEM, organization_id: ORG, created_at: AGORA, direction: "outbound" },
    ];
    const resposta = evento({
      event_type: "ad_event_rule.first_reply",
      entity_kind: "message",
      entity_id: MENSAGEM,
      payload: { conversation_id: CONVERSA, message_id: MENSAGEM },
    });

    contagem = 3; // a empresa já tinha respondido antes
    expect((await conversaoPorRegraHandler.handle(resposta)).detail).toBe("sem_negocio");
    contagem = 0;
    expect((await conversaoPorRegraHandler.handle(resposta)).status).toBe("ok");
  });

  it("a automação dispara só a regra que ela pediu", async () => {
    banco.ad_event_rules = [regra({ trigger: "automacao", stage_id: null })];
    const pedido = (regraId: string) =>
      evento({ event_type: "ad_event_rule.requested", payload: { rule_id: regraId } });
    expect(
      (await conversaoPorRegraHandler.handle(pedido("99999999-9999-4999-8999-999999999999")))
        .detail,
    ).toBe("sem_regra");
    expect((await conversaoPorRegraHandler.handle(pedido(REGRA))).status).toBe("ok");
  });
});

describe("o reenvio e as regras migradas", () => {
  it("regra trocada depois do registro: sai o evento do retrato", async () => {
    banco.ad_event_rules = [regra({ meta_event: "QualifiedLead" })];
    banco.ad_conversion_dispatches = [
      {
        lead_id: LEAD,
        organization_id: ORG,
        event_name: CHAVE,
        status: "error",
        platform: "meta_ads",
        event_occurred_at: AGORA,
        meta_event_name: "LeadSubmitted",
      },
    ];
    const r = await conversaoPorRegraHandler.handle(
      evento({ event_type: "ad_conversion.retry_requested", payload: { event_name: CHAVE } }),
    );
    expect(r.status).toBe("ok");
    expect(mocks.enviar).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventoNaPlataforma: "LeadSubmitted" }),
    );
  });

  it("regra migrada com a chave antiga não reenvia o que já foi", async () => {
    const antiga = `MetaEtapa:${ETAPA}`;
    banco.ad_event_rules = [regra({ event_name: antiga, google_enabled: false })];
    banco.ad_conversion_dispatches = [
      { lead_id: LEAD, organization_id: ORG, event_name: antiga, status: "sent" },
    ];
    expect((await conversaoPorRegraHandler.handle(evento())).detail).toBe("ja_enviada");
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it("o consumidor da venda não trata o reenvio de uma regra", async () => {
    const r = await conversaoDeVendaHandler.handle(
      evento({ event_type: "ad_conversion.retry_requested", payload: { event_name: CHAVE } }),
    );
    expect(r.detail).toBe("outro_evento");
  });
});

describe("a escolha das regras (pura)", () => {
  const base = {
    id: REGRA,
    nome: "x",
    etapaId: ETAPA,
    etiqueta: null,
    chave: CHAVE,
    canal: "todos",
    modoDeValor: "nenhum",
    valorCentavos: null,
    moeda: "BRL",
    meta: { ligada: true, evento: "Lead" },
    google: { ligada: false, acaoId: null, acaoNome: null },
    tiktok: { ligada: false, evento: null },
    ligada: true,
    configuradaEm: AGORA,
  } satisfies Omit<RegraDeEvento, "gatilho">;

  it("regra sem nenhuma plataforma ligada não dispara", () => {
    const semNada: RegraDeEvento = {
      ...base,
      gatilho: "ganho",
      meta: { ligada: false, evento: "Lead" },
    };
    expect(regrasQueDisparam([semNada], "ganho", {})).toHaveLength(0);
  });

  it("gatilho diferente não dispara", () => {
    expect(regrasQueDisparam([{ ...base, gatilho: "ganho" }], "perdido", {})).toHaveLength(0);
  });
});

describe("o transporte da Meta", () => {
  const conversao = {
    organizationId: ORG,
    leadId: LEAD,
    evento: CHAVE as `Regra:${string}`,
    eventoId: `${LEAD}:${CHAVE}`,
    ocorridoEm: new Date(),
    telefone: "5511988887777",
    moeda: "BRL",
  };
  const credencial = { datasetId: "1", accessToken: "t", testEventCode: null };

  it("a lista de conversa da tela é a mesma do transporte", () => {
    expect([...EVENTOS_DA_META_NA_CONVERSA].sort()).toEqual([...EVENTOS_NA_CONVERSA].sort());
  });

  it("evento de site para quem veio do anúncio de WhatsApp é recusado sem ir à rede", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const r = await transporteMeta.enviar(credencial, {
      ...conversao,
      cliqueDeOrigem: "ctwa-abc",
      valorCentavos: null,
      eventoNaPlataforma: "Schedule",
    });
    expect(r.tipo).toBe("permanente");
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("evento de regra com valor leva value e currency", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response('{"events_received":1}', { status: 200 }));
    await transporteMeta.enviar(credencial, {
      ...conversao,
      cliqueDeOrigem: "",
      valorCentavos: 200_00,
      eventoNaPlataforma: "Schedule",
    });
    const corpo = JSON.parse(String((spy.mock.calls[0]![1] as RequestInit).body)) as {
      data: Array<{ event_name: string; custom_data?: { value: number; currency: string } }>;
    };
    expect(corpo.data[0]).toMatchObject({
      event_name: "Schedule",
      custom_data: { value: 200, currency: "BRL" },
    });
    spy.mockRestore();
  });
});

describe("5.5: a Meta recebe o resto da ficha", () => {
  const credencial = { datasetId: "1", accessToken: "t", testEventCode: null };
  const cliente = {
    idExterno: CONTATO,
    email: " Maria@Exemplo.com ",
    nome: "Maria da Silva Gonçalves",
    cidade: "São Paulo",
    estado: "SP",
    cep: "01310-100",
    ip: "200.100.50.25",
    navegador: "Mozilla/5.0",
  };
  const base = {
    organizationId: ORG,
    leadId: LEAD,
    evento: CHAVE as `Regra:${string}`,
    eventoId: `${LEAD}:${CHAVE}`,
    ocorridoEm: new Date(),
    telefone: "5511988887777",
    moeda: "BRL",
    valorCentavos: null,
    eventoNaPlataforma: "Lead",
    cliente,
  };
  const corpoEnviado = (spy: ReturnType<typeof vi.spyOn>) =>
    (
      JSON.parse(String((spy.mock.calls[0]![1] as RequestInit).body)) as {
        data: Array<{ user_data: Record<string, unknown> }>;
      }
    ).data[0]!.user_data;

  it("vindo do site: e-mail, nome, cidade, estado, CEP, país e id em hash; IP e navegador em claro", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response('{"events_received":1}', { status: 200 }));
    const r = await transporteMeta.enviar(credencial, { ...base, cliqueDeOrigem: "" });
    const u = corpoEnviado(spy);
    const { createHash } = await import("node:crypto");
    const h = (v: string) => createHash("sha256").update(v).digest("hex");
    expect(u.em).toEqual([h("maria@exemplo.com")]);
    expect(u.fn).toEqual([h("maria")]);
    expect(u.ln).toEqual([h("goncalves")]);
    expect(u.ct).toEqual([h("saopaulo")]);
    expect(u.st).toEqual([h("sp")]);
    expect(u.zp).toEqual([h("01310100")]);
    expect(u.country).toEqual([h("br")]);
    expect(u.external_id).toEqual([h(CONTATO)]);
    expect(u.client_ip_address).toBe("200.100.50.25");
    expect(u.client_user_agent).toBe("Mozilla/5.0");
    expect(r).toMatchObject({ tipo: "ok" });
    expect(r.tipo === "ok" && r.chaves).toEqual(
      expect.arrayContaining(["ph", "em", "fn", "ct", "external_id", "client_ip_address"]),
    );
    spy.mockRestore();
  });

  it("vindo do anúncio de WhatsApp: só o clique e o telefone, como antes", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response('{"events_received":1}', { status: 200 }));
    await transporteMeta.enviar(credencial, {
      ...base,
      cliqueDeOrigem: "ctwa-abc",
      eventoNaPlataforma: "LeadSubmitted",
    });
    expect(Object.keys(corpoEnviado(spy)).sort()).toEqual(["ctwa_clid", "ph"]);
    spy.mockRestore();
  });

  it("dado que não sobrevive à normalização não vai", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response('{"events_received":1}', { status: 200 }));
    await transporteMeta.enviar(credencial, {
      ...base,
      cliqueDeOrigem: "",
      cliente: { ...cliente, email: "sem-arroba", estado: "São Paulo", cep: "12" },
    });
    const u = corpoEnviado(spy);
    expect(u.em).toBeUndefined();
    expect(u.st).toBeUndefined();
    expect(u.zp).toBeUndefined();
    spy.mockRestore();
  });

  it("o livro-razão guarda quais identificadores foram, sem os valores", async () => {
    mocks.enviar.mockResolvedValue({ tipo: "ok", chaves: ["ph", "em"] });
    await conversaoPorRegraHandler.handle(evento());
    expect(livro()[0]).toMatchObject({ status: "sent", match_keys: ["ph", "em"] });
  });
});

/**
 * O evento diz o que aconteceu; o banco diz se aconteceu. O consumidor relê o
 * fato do gatilho antes de mandar a conversão: evento cujo fato não confere sai
 * como `fato_nao_confere`, e nada vai para a plataforma.
 */
describe("o fato do gatilho é relido no banco antes de enviar", () => {
  it("etapa: o negócio não está na etapa e a timeline não tem a entrada", async () => {
    (banco.crm_leads![0] as Linha).stage_id = "99999999-9999-4999-8999-999999999999";
    const r = await conversaoPorRegraHandler.handle(evento());
    expect(r).toMatchObject({ status: "skipped", detail: "fato_nao_confere" });
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it("etapa: já saiu da etapa, mas a entrada está na timeline perto do evento", async () => {
    (banco.crm_leads![0] as Linha).stage_id = "99999999-9999-4999-8999-999999999999";
    banco.crm_lead_activities = [
      {
        organization_id: ORG,
        lead_id: LEAD,
        type: "stage_changed",
        payload: { to_stage_id: ETAPA },
        created_at: "2026-11-02T11:59:30.000Z",
      },
    ];
    const r = await conversaoPorRegraHandler.handle(evento());
    expect(r.status).toBe("ok");
  });

  it("etapa: a entrada da timeline é de antes da regra existir", async () => {
    (banco.crm_leads![0] as Linha).stage_id = "99999999-9999-4999-8999-999999999999";
    banco.ad_event_rules = [regra({ configured_at: "2026-11-02T11:59:50.000Z" })];
    banco.crm_lead_activities = [
      {
        organization_id: ORG,
        lead_id: LEAD,
        type: "stage_changed",
        payload: { to_stage_id: ETAPA },
        created_at: "2026-11-02T11:59:30.000Z",
      },
    ];
    const r = await conversaoPorRegraHandler.handle(evento());
    expect(r.detail).toBe("anterior_a_configuracao");
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it("etiqueta: o contato não tem a etiqueta que o evento diz", async () => {
    banco.ad_event_rules = [regra({ trigger: "etiqueta", stage_id: null, tag: "Orçamento" })];
    banco.contacts = [{ id: CONTATO, organization_id: ORG, tags: ["outra"] }];
    const r = await conversaoPorRegraHandler.handle(
      evento({
        event_type: "contact.tag_added",
        entity_kind: "contact",
        entity_id: CONTATO,
        payload: { added_tags: ["orcamento"] },
      }),
    );
    expect(r).toMatchObject({ status: "skipped", detail: "fato_nao_confere" });
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it("etiqueta no negócio: confere pelas etiquetas do próprio negócio", async () => {
    banco.ad_event_rules = [regra({ trigger: "etiqueta", stage_id: null, tag: "Orçamento" })];
    const doNegocio = evento({ event_type: "lead.tag_added", payload: { added_tags: ["Orçamento"] } });
    expect((await conversaoPorRegraHandler.handle(doNegocio)).detail).toBe("fato_nao_confere");
    (banco.crm_leads![0] as Linha).tags = ["orçamento"];
    expect((await conversaoPorRegraHandler.handle(doNegocio)).status).toBe("ok");
  });

  it("compareceu: o agendamento não está concluído", async () => {
    banco.ad_event_rules = [regra({ trigger: "compareceu", stage_id: null, meta_event: "Schedule" })];
    banco.calendar_appointments = [
      { id: AGENDA, organization_id: ORG, contact_id: CONTATO, status: "confirmed" },
    ];
    const r = await conversaoPorRegraHandler.handle(
      evento({
        event_type: "appointment.completed",
        entity_kind: "calendar_appointment",
        entity_id: AGENDA,
        payload: {},
      }),
    );
    expect(r).toMatchObject({ status: "skipped", detail: "fato_nao_confere" });
  });

  it("agendamento marcado: cancelado não conta, e o de outra empresa não é alcançado", async () => {
    banco.ad_event_rules = [
      regra({ trigger: "agendamento_marcado", stage_id: null, meta_event: "Schedule" }),
    ];
    const marcado = evento({
      event_type: "appointment.created",
      entity_kind: "calendar_appointment",
      entity_id: AGENDA,
      payload: {},
    });
    banco.calendar_appointments = [
      { id: AGENDA, organization_id: ORG, contact_id: CONTATO, status: "cancelled" },
    ];
    expect((await conversaoPorRegraHandler.handle(marcado)).detail).toBe("fato_nao_confere");
    banco.calendar_appointments = [
      {
        id: AGENDA,
        organization_id: "99999999-9999-4999-8999-999999999999",
        contact_id: CONTATO,
        status: "confirmed",
      },
    ];
    expect((await conversaoPorRegraHandler.handle(marcado)).detail).toBe("sem_negocio");
    banco.calendar_appointments = [
      {
        id: AGENDA,
        organization_id: ORG,
        contact_id: CONTATO,
        status: "confirmed",
        created_at: "2026-11-02T11:59:00Z",
      },
    ];
    expect((await conversaoPorRegraHandler.handle(marcado)).status).toBe("ok");
  });

  it("negócio novo: o negócio não existe, ou nasceu antes da regra", async () => {
    banco.ad_event_rules = [regra({ trigger: "novo_negocio", stage_id: null, meta_event: "Lead" })];
    const novo = evento({
      event_type: "lead.created",
      entity_id: "99999999-9999-4999-8999-999999999999",
      payload: {},
    });
    expect((await conversaoPorRegraHandler.handle(novo)).detail).toBe("fato_nao_confere");

    (banco.crm_leads![0] as Linha).created_at = "2026-10-01T00:00:00Z";
    const antigo = await conversaoPorRegraHandler.handle(
      evento({ event_type: "lead.created", payload: {} }),
    );
    expect(antigo.detail).toBe("anterior_a_configuracao");
    expect(mocks.enviar).not.toHaveBeenCalled();
  });
});
