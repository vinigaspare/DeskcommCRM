import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  argumentos,
  bancoFalso,
  operacao,
  type BancoFalso,
  type Cadeia,
  type Resposta,
} from "@/tests/helpers/banco-falso-da-cobranca";

/**
 * A CAPTAÇÃO PÚBLICA NA BORDA: tamanho, limite de envios e prova de origem.
 *
 * 1. o corpo tem teto: acima dele a rota responde 413 sem ler o resto, e o
 *    arquivo de recebimento guarda o corpo com corte;
 * 2. o limite de envios é por remetente, e a cota da fonte só é gasta depois
 *    da assinatura: um remetente que estoura o próprio balde não cala os outros,
 *    e quem não assina não gasta a cota de uma fonte com segredo. A recusa
 *    deixa rastro na tela "Leads recebidos", uma linha por minuto;
 * 3. sem assinatura, o envio não reescreve o consentimento de contato que já
 *    existia nem autoriza o contato para a IA, venha na forma que vier.
 *
 * O limite de envios é um contador em memória deste arquivo: o teste afirma
 * QUAIS baldes a rota cobra e em que ordem, sem depender de Redis.
 */

const h = vi.hoisted(() => ({
  banco: undefined as unknown as BancoFalso,
  contadores: new Map<string, number>(),
  registrar: vi.fn(async (..._args: unknown[]) => undefined),
  criarLead: vi.fn(async (..._args: unknown[]) => ({ id: "lead-novo" })),
  autorizarIA: vi.fn(async (..._args: unknown[]) => undefined),
  gravarRastreio: vi.fn(async (..._args: unknown[]) => undefined),
  segredo: null as string | null,
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => h.banco.cliente }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({
  checkRateLimit: async (bucket: string, limit: number) => {
    const count = (h.contadores.get(bucket) ?? 0) + 1;
    h.contadores.set(bucket, count);
    return { allowed: count <= limit, count, limit, window_sec: 60 };
  },
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/webhooks/secrets", () => ({ decryptWebhookSecret: async () => h.segredo }));
vi.mock("@/lib/webhooks/captacao", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  registrarCaptacao: h.registrar,
}));
vi.mock("@/app/api/v1/leads/_handler", () => ({
  createLeadHandler: h.criarLead,
  updateLeadHandler: vi.fn(),
  moveLeadHandler: vi.fn(),
}));
vi.mock("@/lib/ai/elegibilidade/autorizacao", () => ({ autorizarContatoParaIA: h.autorizarIA }));
vi.mock("@/lib/leads/consentimento-de-rastreio", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  gravarConsentimentoDoRastreio: h.gravarRastreio,
}));
vi.mock("@/lib/dev/kick-local-pipeline", () => ({ kickLocalPipeline: async () => undefined }));

import { HEADER_ASSINATURA_DE_ENTRADA } from "@/lib/webhooks/assinatura";

import { POST } from "./route";

const TOKEN = "token-do-formulario-0001";
const SEGREDO = "segredo-da-fonte-com-tamanho-real";
const TETO_DO_CORPO = 256 * 1024;
const TETO_NO_ARQUIVO = 32 * 1024;

const FONTE_BASE = {
  id: "fonte-1",
  name: "Formulário do site",
  organization_id: "org-1",
  secret_encrypted: null as string | null,
  default_pipeline_id: "pipe-1",
  default_stage_id: "stage-1",
  field_map: {},
  form_fields: [],
  redirect_to: null,
  is_active: true,
  authorize_ai_on_capture: false,
  update_existing_lead_on_capture: false,
  reuse_open_lead_on_capture: false,
};
let fonte: typeof FONTE_BASE;

/** O contato que JÁ existe com o telefone do envio. `null` = ninguém. */
let contatoExistente: Record<string, unknown> | null;

function responder(c: Cadeia): Resposta {
  if (c.tabela === "webhook_sources") return { data: fonte };
  if (c.tabela === "contacts") {
    if (operacao(c) !== "select") return { data: null };
    return { data: contatoExistente ? [contatoExistente] : [] };
  }
  return { data: null };
}

const RESPONDI = JSON.parse(readFileSync("tests/fixtures/webhooks/respondi-imobiliario.json", "utf8")) as Record<
  string,
  unknown
>;

function respondi(respondentId: string, recusa: boolean): Record<string, unknown> {
  const p = JSON.parse(JSON.stringify(RESPONDI)) as Record<string, unknown>;
  const respondent = p.respondent as Record<string, unknown>;
  respondent.respondent_id = respondentId;
  if (recusa) {
    const legal = (respondent.raw_answers as Array<Record<string, unknown>>).find(
      (r) => (r.question as Record<string, unknown>).question_type === "legaltext",
    )!;
    legal.answer = "no";
    (respondent.answers as Record<string, unknown>)["Autorização de contato"] = "Não aceito";
  }
  return p;
}

function respondiSemPergunta(respondentId: string): Record<string, unknown> {
  const p = respondi(respondentId, false);
  const respondent = p.respondent as Record<string, unknown>;
  respondent.raw_answers = (respondent.raw_answers as Array<Record<string, unknown>>).filter(
    (r) => (r.question as Record<string, unknown>).question_type !== "legaltext",
  );
  const answers = respondent.answers as Record<string, unknown>;
  for (const k of Object.keys(answers)) if (/autoriza|aceito receber|consent/i.test(k)) delete answers[k];
  return p;
}

async function enviar(
  corpo: string,
  opcoes: { ip?: string; assinar?: boolean; headers?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-forwarded-for": opcoes.ip ?? "203.0.113.10",
    ...(opcoes.headers ?? {}),
  };
  if (opcoes.assinar) headers[HEADER_ASSINATURA_DE_ENTRADA] = createHmac("sha256", SEGREDO).update(corpo).digest("hex");
  const req = new NextRequest(`http://localhost/api/v1/webhooks/in/${TOKEN}`, { method: "POST", body: corpo, headers });
  return (await POST(req, { params: Promise.resolve({ token: TOKEN }) })) as Response;
}

const ENVIO_SIMPLES = JSON.stringify({ nome: "Dora", email: "dora@example.com" });

const motivos = () =>
  (h.registrar.mock.calls as unknown as Array<[unknown, { rejectReason?: string }]>).map((c) => c[1].rejectReason);
const insercoes = (tabela: string) =>
  h.banco.cadeias.filter((c) => c.tabela === tabela && operacao(c) === "insert");
const escritasDeConsentimento = () =>
  h.banco.cadeias.filter((c) => {
    if (c.tabela !== "contacts" || operacao(c) !== "update") return false;
    const payload = argumentos(c, "update")?.[0] as Record<string, unknown> | undefined;
    return !!payload && "consent" in payload;
  });

beforeEach(() => {
  vi.clearAllMocks();
  h.contadores.clear();
  h.segredo = null;
  h.criarLead.mockResolvedValue({ id: "lead-novo" });
  fonte = { ...FONTE_BASE };
  contatoExistente = null;
  h.banco = bancoFalso(responder, () => ({}));
});

describe("o corpo da captação tem teto", () => {
  it("tamanho declarado acima do teto: 413 sem ler a fonte, sem arquivo e sem lead, com rastro na tela", async () => {
    const res = await enviar(ENVIO_SIMPLES, { headers: { "content-length": String(TETO_DO_CORPO + 1) } });
    expect(res.status).toBe(413);
    expect(h.criarLead).not.toHaveBeenCalled();
    expect(insercoes("webhook_events_log")).toHaveLength(0);
    expect(motivos()).toEqual(["corpo_grande_demais"]);
  });

  it("corpo acima do teto sem tamanho declarado: a leitura para no teto e responde 413", async () => {
    const grande = JSON.stringify({ nome: "Dora", email: "dora@example.com", obs: "x".repeat(TETO_DO_CORPO) });
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(grande));
        c.close();
      },
    });
    const req = new NextRequest(`http://localhost/api/v1/webhooks/in/${TOKEN}`, {
      method: "POST",
      body: stream,
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.10" },
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1]);
    const res = (await POST(req, { params: Promise.resolve({ token: TOKEN }) })) as Response;
    expect(res.status).toBe(413);
    expect(h.criarLead).not.toHaveBeenCalled();
    expect(insercoes("webhook_events_log")).toHaveLength(0);
  });

  it("corpo abaixo do teto da rota mas acima do teto do arquivo: o lead entra e o arquivo guarda o corpo cortado", async () => {
    const corpo = JSON.stringify({ nome: "Dora", email: "dora@example.com", obs: "y".repeat(100 * 1024) });
    const res = await enviar(corpo);
    expect(res.status).toBe(200);
    expect(h.criarLead).toHaveBeenCalledTimes(1);
    const [log] = insercoes("webhook_events_log");
    const linha = argumentos(log!, "insert")?.[0] as { raw_body: string; payload_parsed: Record<string, unknown> };
    expect(linha.raw_body.length).toBeLessThan(TETO_NO_ARQUIVO + 200);
    expect(linha.raw_body).toContain("[corpo cortado:");
    expect(String(linha.payload_parsed.obs).length).toBeLessThan(2100);
  });

  it("controle: corpo pequeno vai inteiro para o arquivo", async () => {
    await enviar(ENVIO_SIMPLES);
    const [log] = insercoes("webhook_events_log");
    expect((argumentos(log!, "insert")?.[0] as { raw_body: string }).raw_body).toBe(ENVIO_SIMPLES);
  });
});

describe("o limite de envios não deixa um remetente calar a fonte", () => {
  it("o remetente que estoura o próprio balde recebe 429, e o envio de outro remetente entra", async () => {
    for (let i = 0; i < 60; i++) expect((await enviar("{}", { ip: "198.51.100.7" })).status).toBe(400);
    expect((await enviar("{}", { ip: "198.51.100.7" })).status).toBe(429);

    const res = await enviar(ENVIO_SIMPLES, { ip: "203.0.113.55" });
    expect(res.status).toBe(200);
    expect(h.criarLead).toHaveBeenCalledTimes(1);
  });

  it("numa fonte com segredo, quem não assina não gasta a cota da fonte", async () => {
    fonte.secret_encrypted = "cifrado";
    h.segredo = SEGREDO;
    // 400 envios sem assinatura, de 10 remetentes, cada um abaixo do próprio balde.
    for (let i = 0; i < 400; i++) {
      expect((await enviar(ENVIO_SIMPLES, { ip: `198.51.100.${i % 10}` })).status).toBe(401);
    }
    const res = await enviar(ENVIO_SIMPLES, { ip: "203.0.113.55", assinar: true });
    expect(res.status).toBe(200);
    expect(h.criarLead).toHaveBeenCalledTimes(1);
  });

  it("a recusa por limite deixa uma linha na tela, e só uma por minuto", async () => {
    for (let i = 0; i < 60; i++) await enviar("{}", { ip: "198.51.100.7" });
    h.registrar.mockClear();
    for (let i = 0; i < 5; i++) expect((await enviar("{}", { ip: "198.51.100.7" })).status).toBe(429);
    expect(motivos()).toEqual(["limite_de_envios"]);
  });
});

describe("sem assinatura, o envio não fala por outra pessoa", () => {
  const CONTATO = { id: "contato-1", phone_number: "+5515988887777", name: "Maria Exemplo" };

  it("recusa do Respondi sem assinatura É aplicada ao contato que já existia (o lado que a LGPD protege)", async () => {
    contatoExistente = { ...CONTATO };
    const res = await enviar(JSON.stringify(respondi("resp-1", true)));
    expect(res.status).toBe(200);
    const [escrita] = escritasDeConsentimento();
    expect(escrita).toBeDefined();
    const consent = (argumentos(escrita!, "update")?.[0] as { consent: { marketing: Record<string, unknown> } })
      .consent;
    expect(consent.marketing.granted_at).toBeNull();
    expect(consent.marketing.declined_at).toBeTruthy();
  });

  it("concessão do Respondi sem assinatura não reescreve o contato que já existia", async () => {
    contatoExistente = { ...CONTATO };
    await enviar(JSON.stringify(respondi("resp-2", false)));
    expect(escritasDeConsentimento()).toHaveLength(0);
  });

  it("Respondi sem assinatura não autoriza o contato para a IA", async () => {
    contatoExistente = { ...CONTATO };
    await enviar(JSON.stringify(respondiSemPergunta("resp-3")));
    expect(h.autorizarIA).not.toHaveBeenCalled();
  });

  it("aceite de rastreio sem assinatura não é gravado em contato que já existia; a recusa é", async () => {
    contatoExistente = { ...CONTATO };
    await enviar(JSON.stringify({ nome: "Maria", telefone: "15988887777", consentimento_marketing: "sim" }));
    expect(h.gravarRastreio).not.toHaveBeenCalled();

    await enviar(JSON.stringify({ nome: "Maria", telefone: "15988887777", consentimento_marketing: "nao" }));
    expect(h.gravarRastreio).toHaveBeenCalledTimes(1);
    expect(h.gravarRastreio.mock.calls[0]![3]).toBe("recusado");
  });

  it("controle: com assinatura conferida, o consentimento é gravado e a IA é autorizada", async () => {
    fonte.secret_encrypted = "cifrado";
    h.segredo = SEGREDO;
    contatoExistente = { ...CONTATO };
    await enviar(JSON.stringify(respondi("resp-4", true)), { assinar: true });
    expect(escritasDeConsentimento()).toHaveLength(1);

    // A concessão assinada também é gravada.
    h.banco = bancoFalso(responder, () => ({}));
    await enviar(JSON.stringify(respondi("resp-4b", false)), { assinar: true });
    expect(escritasDeConsentimento()).toHaveLength(1);

    h.autorizarIA.mockClear();
    h.banco = bancoFalso(responder, () => ({}));
    await enviar(JSON.stringify(respondiSemPergunta("resp-5")), { assinar: true });
    expect(h.autorizarIA).toHaveBeenCalledTimes(1);

    await enviar(JSON.stringify({ nome: "Maria", telefone: "15988887777", consentimento_marketing: "sim" }), {
      assinar: true,
    });
    expect(h.gravarRastreio).toHaveBeenCalledTimes(1);
  });
});
