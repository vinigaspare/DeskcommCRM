import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mock.admin }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));

import { copiaDoTitular } from "@/lib/lgpd/copia-do-titular";
import { collectExportData } from "@/lib/lgpd/export-collector";

type Row = Record<string, unknown>;
const ORG = "org-a";
const CONTACT = "contato-a";
const pedido = { organizationId: ORG, requestId: "pedido-sintetico", contactId: CONTACT, externalCustomerId: null };
const dele = { organization_id: ORG, contact_id: CONTACT };

let rows: Record<string, Row[]>;
const colunasLidas: Record<string, string> = {};

/** O transporte aplica os filtros e as colunas que o coletor pediu. */
class Consulta {
  colunas = "*";
  filtros: Array<[string, unknown]> = [];
  faixa: [number, number] = [0, 999];
  constructor(readonly tabela: string) {}
  select(colunas: string) { this.colunas = colunas; colunasLidas[this.tabela] = colunas; return this; }
  eq(campo: string, valor: unknown) { this.filtros.push([campo, valor]); return this; }
  in() { return this; }
  or() { return this; }
  order() { return this; }
  limit(total: number) { this.faixa = [0, total - 1]; return this; }
  range(inicio: number, fim: number) { this.faixa = [inicio, fim]; return this; }
  async maybeSingle() { const r = await this.executar(); return { ...r, data: r.data[0] ?? null }; }
  then(resolve: (r: unknown) => unknown, reject?: (e: unknown) => unknown) { return this.executar().then(resolve, reject); }
  async executar() {
    const data = (rows[this.tabela] ?? [])
      .filter((r) => this.filtros.every(([campo, valor]) => r[campo] === valor))
      .slice(this.faixa[0], this.faixa[1] + 1)
      .map((r) => (this.colunas === "*" ? r : Object.fromEntries(this.colunas.split(",").map((c) => [c.trim(), r[c.trim()]]))));
    return { data, error: null };
  }
}

beforeEach(() => {
  rows = {
    organizations: [{ id: ORG, legal_name: "Empresa sintética", display_name: "Sintética", country: "BR", settings: {} }],
    contacts: [{ id: CONTACT, organization_id: ORG, name: "Pessoa sintética", phone_number: null, wa_lid: null, tags: [], custom_fields: {} }],
  };
  mock.admin.mockReturnValue({ from: (tabela: string) => new Consulta(tabela) });
});

describe("a cópia do titular traz o que a 9931 limpa", () => {
  it("entrega as sete seções, só do titular e sem o que é da equipe", async () => {
    rows.scheduled_messages = [
      { ...dele, body: "Sua consulta é amanhã", send_at: "t1", status: "pending", sent_at: null, cancelled_at: null, cancel_reason: null, created_at: "t0", created_by: "PRIVADO-ATENDENTE", error_message: "PRIVADO-ERRO" },
      { organization_id: ORG, contact_id: "contato-b", body: "PRIVADO-OUTRO" },
      { organization_id: "org-b", contact_id: CONTACT, body: "PRIVADO-OUTRA-EMPRESA" },
    ];
    rows.automation_rule_waits = [
      { ...dele, evento: { event_type: "instagram.comment_received", payload: { text: "quero saber o preço" }, metadata: { ip: "PRIVADO-IP" } }, status: "pendente", retomar_em: "t2", created_at: "t0", acoes: "PRIVADO-PASSOS" },
    ];
    rows.instagram_comentarios = [
      { ...dele, autor_usuario: "fulana", texto: "quero saber o preço", comentado_em: "t0", resposta_publica_em: null, resposta_privada_em: null, comment_id: "PRIVADO-COMENTARIO", autor_id: "PRIVADO-AUTOR" },
    ];
    rows.cliques_em_links = [{ ...dele, url: "https://exemplo.test/oferta", clicado_em: "t0", rule_id: "PRIVADO-REGRA" }];
    rows.conversations = [{ id: "conversa-dele", ...dele }];
    rows.ai_chunks = [
      { organization_id: ORG, content: "Lead: quero saber o preço", created_at: "t0", embedding: "PRIVADO-VETOR" },
      { organization_id: "org-b", content: "PRIVADO-OUTRA-EMPRESA", created_at: "t0" },
    ];
    rows.csat_surveys = [
      { ...dele, status: "answered", score: 5, sent_at: "t0", answered_at: "t1", attendant_user_id: "PRIVADO-ATENDENTE", error_message: "PRIVADO-ERRO" },
    ];
    rows.lead_recoveries = [
      { ...dele, passo: 1, situacao: "ativa", motivo_do_fim: null, perdido_em: "t0", ultimo_toque_em: null, ultimo_canal: "whatsapp", criada_em: "t0" },
    ];
    rows.site_chat_visitors = [{ ...dele, created_at: "t0", last_seen_at: "t1", token_hash: "PRIVADO-HASH" }];
    rows.cron_jobs = [
      {
        ...dele,
        job_kind: "followup_turn",
        next_run_at: "t3",
        enabled: true,
        cancelled_at: null,
        cancel_reason: null,
        created_at: "t0",
        payload: { reason: "pediu retorno", promise: "mando o orçamento", promised_at: "t3", context_snapshot: "falou do preço", source: "PRIVADO-ORIGEM" },
      },
      { organization_id: ORG, contact_id: "contato-b", job_kind: "followup_turn", payload: { reason: "PRIVADO-OUTRO" } },
    ];

    const copia = copiaDoTitular(await collectExportData(pedido), "BR");

    expect(copia.mensagens_agendadas).toEqual([
      { body: "Sua consulta é amanhã", send_at: "t1", status: "pending", sent_at: null, cancelled_at: null, cancel_reason: null, created_at: "t0" },
    ]);
    expect(copia.automacoes_em_espera).toEqual([
      { evento: "instagram.comment_received", dados_do_evento: { text: "quero saber o preço" }, status: "pendente", retomar_em: "t2", created_at: "t0" },
    ]);
    expect(copia.comentarios_do_instagram).toMatchObject([{ autor_usuario: "fulana", texto: "quero saber o preço" }]);
    expect(copia.cliques_em_links).toEqual([{ url: "https://exemplo.test/oferta", clicado_em: "t0" }]);
    expect(copia.pesquisas_de_satisfacao).toEqual([{ status: "answered", score: 5, sent_at: "t0", answered_at: "t1" }]);
    expect(copia.trechos_de_conhecimento).toEqual([{ content: "Lead: quero saber o preço", created_at: "t0" }]);
    expect(copia.recuperacoes_de_negocio).toMatchObject([{ passo: 1, situacao: "ativa", ultimo_canal: "whatsapp" }]);
    expect(copia.visitas_ao_chat_do_site).toEqual([{ created_at: "t0", last_seen_at: "t1" }]);
    // 9972: o retorno agendado, com o que a anonimização tira do payload.
    expect(copia.retornos_agendados).toEqual([
      {
        next_run_at: "t3",
        enabled: true,
        cancelled_at: null,
        cancel_reason: null,
        created_at: "t0",
        reason: "pediu retorno",
        promise: "mando o orçamento",
        promised_at: "t3",
        context_snapshot: "falou do preço",
      },
    ]);
    expect(JSON.stringify(copia)).not.toContain("PRIVADO");
    expect(colunasLidas.site_chat_visitors).not.toContain("token_hash");
  });

  it("sem nada nelas, as seções não aparecem e a cópia segue como era", async () => {
    const payload = await collectExportData(pedido);
    for (const secao of ["mensagens_agendadas", "automacoes_em_espera", "comentarios_do_instagram", "cliques_em_links", "pesquisas_de_satisfacao", "trechos_de_conhecimento", "recuperacoes_de_negocio", "visitas_ao_chat_do_site", "retornos_agendados"]) {
      expect(payload).not.toHaveProperty(secao);
    }
  });
});
