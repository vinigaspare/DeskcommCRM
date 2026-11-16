/**
 * NAUTILUS, base E, Etapa 2: `carregarHoje`, os dados da tela Hoje.
 *
 * O banco é falso e APLICA os filtros: um dublê que os ignorasse deixaria
 * passar a contagem errada, que é exatamente o que este arquivo mede (quem é
 * contato novo, quem espera há mais de 1 hora, o que entra na soma do mês).
 */
import { describe, expect, it } from "vitest";

import { carregarHoje } from "./inicio";

const ORG = "org-1";
const OUTRA = "org-2";
const EU = "user-1";
const FUSO = "America/Sao_Paulo";
// Quinta-feira, 12/11/2026, 15h em Brasília.
const agora = new Date("2026-11-12T18:00:00.000Z");
const min = (n: number) => new Date(agora.getTime() - n * 60_000).toISOString();

type Linha = Record<string, unknown>;

function banco(tabelas: Record<string, Linha[]>) {
  const from = (tabela: string) => {
    let linhas = [...(tabelas[tabela] ?? [])];
    let teto = Infinity;
    const b: Record<string, unknown> = {
      select: () => b,
      order: () => b,
      limit: (n: number) => ((teto = n), b),
      eq: (c: string, v: unknown) => ((linhas = linhas.filter((l) => l[c] === v)), b),
      neq: (c: string, v: unknown) => ((linhas = linhas.filter((l) => l[c] !== v)), b),
      is: (c: string, v: unknown) => ((linhas = linhas.filter((l) => (l[c] ?? null) === v)), b),
      in: (c: string, v: unknown[]) => ((linhas = linhas.filter((l) => v.includes(l[c]))), b),
      lt: (c: string, v: string) => ((linhas = linhas.filter((l) => l[c] != null && String(l[c]) < v)), b),
      gte: (c: string, v: string) => ((linhas = linhas.filter((l) => l[c] != null && String(l[c]) >= v)), b),
      // Os `or` daqui são o de tarefas (minhas ou sem dono) e o de parados: o
      // dublê não os interpreta, e os casos abaixo não dependem deles.
      or: () => b,
      then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: linhas.slice(0, teto), count: linhas.length, error: null }).then(ok),
    };
    return b;
  };
  return { from } as never;
}

const conversa = (id: string, extra: Linha): Linha => ({
  id, organization_id: ORG, status: "open", is_group: false, channel: "whatsapp", last_inbound_at: min(5), last_outbound_at: null,
  last_message_preview: "Oi", assigned_to_user_id: EU, assignee_kind: "user",
  contacts: { id: `contato-${id}`, name: `Contato ${id}`, display_name: null, phone_number: null, address_book_name: null, avatar_storage_path: null },
  ...extra,
});

function dados(): Record<string, Linha[]> {
  return {
    contacts: [
      // Hoje (depois das 3h UTC): três valem, e três não são "contato novo".
      { id: "n1", organization_id: ORG, kind: "person", is_personal: false, is_merged_into: null, created_at: "2026-11-12T12:00:00.000Z" },
      { id: "n2", organization_id: ORG, kind: "person", is_personal: false, is_merged_into: null, created_at: "2026-11-12T13:00:00.000Z" },
      { id: "n3", organization_id: ORG, kind: "person", is_personal: false, is_merged_into: null, created_at: "2026-11-12T17:00:00.000Z" },
      { id: "grupo", organization_id: ORG, kind: "whatsapp_group", is_personal: false, is_merged_into: null, created_at: "2026-11-12T12:00:00.000Z" },
      { id: "pessoal", organization_id: ORG, kind: "person", is_personal: true, is_merged_into: null, created_at: "2026-11-12T12:00:00.000Z" },
      { id: "fundido", organization_id: ORG, kind: "person", is_personal: false, is_merged_into: "n1", created_at: "2026-11-12T12:00:00.000Z" },
      { id: "de-outra", organization_id: OUTRA, kind: "person", is_personal: false, is_merged_into: null, created_at: "2026-11-12T12:00:00.000Z" },
      // Ontem, até a mesma hora (15h): dois. O das 20h de ontem fica fora da comparação.
      { id: "o1", organization_id: ORG, kind: "person", is_personal: false, is_merged_into: null, created_at: "2026-11-11T13:00:00.000Z" },
      { id: "o2", organization_id: ORG, kind: "person", is_personal: false, is_merged_into: null, created_at: "2026-11-11T16:00:00.000Z" },
      { id: "o-noite", organization_id: ORG, kind: "person", is_personal: false, is_merged_into: null, created_at: "2026-11-11T23:00:00.000Z" },
    ],
    conversations: [
      conversa("recente", { last_inbound_at: min(10) }),
      conversa("antiga", { last_inbound_at: min(95), channel: "instagram", last_message_preview: "Quanto custa?" }),
      conversa("sem-dono", { last_inbound_at: min(200), assigned_to_user_id: null, assignee_kind: null }),
      // Já respondida: a equipe falou por último.
      conversa("respondida", { last_inbound_at: min(300), last_outbound_at: min(100) }),
      conversa("grupo", { is_group: true, last_inbound_at: min(300) }),
    ],
    calendar_appointments: [
      { id: "a1", organization_id: ORG, title: "Marcos Vieira · Avaliação", starts_at: "2026-11-12T12:00:00.000Z", status: "completed" },
      { id: "a2", organization_id: ORG, title: "Juliana Prado · Limpeza", starts_at: "2026-11-12T20:00:00.000Z", status: "pending" },
      { id: "a-cancelado", organization_id: ORG, title: "Cancelado", starts_at: "2026-11-12T21:00:00.000Z", status: "cancelled" },
      { id: "a-sexta", organization_id: ORG, title: "Sexta", starts_at: "2026-11-13T14:00:00.000Z", status: "confirmed" },
    ],
    crm_tasks: [],
    crm_metas: [{ organization_id: ORG, indicador: "vendas_ganhas", periodo: "2026-11-01", alvo: 12 }],
    crm_pipelines: [
      { id: "funil", organization_id: ORG, name: "Pacientes", is_default: true, is_archived: false, position: 0 },
      { id: "outro", organization_id: ORG, name: "Outro", is_default: false, is_archived: false, position: 1 },
    ],
    crm_stages: [
      { id: "novo", pipeline_id: "funil", name: "Novo contato", position: 0, is_won: false, is_lost: false, is_archived: false },
      { id: "fechado", pipeline_id: "funil", name: "Fechado", position: 1, is_won: true, is_lost: false, is_archived: false },
      { id: "perdido", pipeline_id: "funil", name: "Perdido", position: 2, is_won: false, is_lost: true, is_archived: false },
    ],
    crm_leads: [
      { id: "l1", organization_id: ORG, pipeline_id: "funil", stage_id: "novo", status: "open", stage_changed_at: min(1), last_activity_at: min(1) },
      { id: "l2", organization_id: ORG, pipeline_id: "funil", stage_id: "novo", status: "open", stage_changed_at: min(1), last_activity_at: min(1) },
      { id: "g1", organization_id: ORG, pipeline_id: "funil", stage_id: "fechado", status: "won", closed_at: "2026-11-05T12:00:00.000Z", value_cents: 480_000, currency: "BRL" },
      { id: "g2", organization_id: ORG, pipeline_id: "outro", stage_id: null, status: "won", closed_at: "2026-11-06T12:00:00.000Z", value_cents: "120000", currency: null },
      { id: "g-dolar", organization_id: ORG, pipeline_id: "funil", stage_id: "fechado", status: "won", closed_at: "2026-11-07T12:00:00.000Z", value_cents: 90_000, currency: "USD" },
      { id: "g-outubro", organization_id: ORG, pipeline_id: "funil", stage_id: "fechado", status: "won", closed_at: "2026-10-20T12:00:00.000Z", value_cents: 999_000, currency: "BRL" },
    ],
  };
}

const ctx = { orgId: ORG, userId: EU, fuso: FUSO, agora, periodo: "hoje" as const, moeda: "BRL" };

describe("carregarHoje", () => {
  it("contato novo é gente, da empresa, não fundida e não pessoal, e compara com ontem até a mesma hora", async () => {
    const d = await carregarHoje(banco(dados()), ctx);
    expect(d.novos).toEqual({ atual: 3, anterior: 2, falhou: false });
  });

  it("quem espera: sem a respondida e sem o grupo, a mais antiga primeiro, com a prévia e o canal", async () => {
    const d = await carregarHoje(banco(dados()), ctx);
    expect(d.esperando.total).toBe(3);
    expect(d.esperando.itens.map((c) => c.id)).toEqual(["sem-dono", "antiga", "recente"]);
    expect(d.esperando.itens[1]).toMatchObject({ canal: "instagram", previa: "Quanto custa?" });
  });

  it("conta quem espera há mais de 1 hora e quem está sem responsável", async () => {
    const d = await carregarHoje(banco(dados()), ctx);
    expect(d.esperando.haMaisDeUmaHora).toBe(2);
    expect(d.esperando.semResponsavel).toBe(1);
  });

  it("a agenda de hoje deixa o cancelado de fora e conta o que falta confirmar", async () => {
    const d = await carregarHoje(banco(dados()), ctx);
    expect(d.agenda.itens.map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(d.agenda.noPeriodo).toBe(2);
    expect(d.agenda.aConfirmar).toBe(1);
  });

  it("na semana, o número de agendados é o da semana, e a lista continua sendo a de hoje", async () => {
    const d = await carregarHoje(banco(dados()), { ...ctx, periodo: "semana" });
    expect(d.agenda.noPeriodo).toBe(3);
    expect(d.agenda.itens).toHaveLength(2);
  });

  it("vendido no mês soma só a moeda da empresa e só o que fechou neste mês", async () => {
    const d = await carregarHoje(banco(dados()), ctx);
    // 4.800,00 + 1.200,00 (sem moeda vale a da empresa). O dólar e o de outubro ficam de fora da soma.
    expect(d.vendido.centavos).toBe(600_000);
    expect(d.vendido.ganhas).toBe(3);
    expect(d.vendido.alvo).toBe(12);
  });

  it("o funil é o padrão, sem a etapa de perda, e a etapa de ganho conta os ganhos do mês naquele funil", async () => {
    const d = await carregarHoje(banco(dados()), ctx);
    expect(d.funil.nome).toBe("Pacientes");
    expect(d.funil.etapas).toEqual([
      { id: "novo", nome: "Novo contato", total: 2, ganho: false },
      { id: "fechado", nome: "Fechado", total: 2, ganho: true },
    ]);
  });

  it("empresa sem funil não quebra: o bloco vem vazio", async () => {
    const semFunil = dados();
    semFunil.crm_pipelines = [];
    const d = await carregarHoje(banco(semFunil), ctx);
    expect(d.funil).toEqual({ nome: null, etapas: [], falhou: false });
  });
});
