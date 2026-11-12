/**
 * O caminho da ligação da IA com banco: pedir põe na fila, a fila disca uma
 * vez só (ou adia, ou recusa), e a conclusão age pelo resultado.
 *
 * O banco é um falso em memória que entende só o que estes módulos usam. A
 * regra de "pode ligar" tem teste próprio (`pode-ligar.test.ts`); aqui ela é
 * dublada para cada caso escolher o contexto.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { JANELA_PADRAO } from "./config";
import type * as PodeLigar from "./pode-ligar";
import type { ContextoParaLigar } from "./pode-ligar";

type Linha = Record<string, unknown>;

const estado = vi.hoisted(() => ({
  contexto: null as unknown,
  confirmados: [] as string[],
  tarefas: [] as Array<Record<string, unknown>>,
  atividades: [] as Array<Record<string, unknown>>,
  auditorias: [] as Array<Record<string, unknown>>,
  livres: [] as Array<{ userId: string; currentLoad: number; lastAssignedAt: number | null }>,
}));

vi.mock("./pode-ligar", async (original) => ({
  ...(await original<typeof PodeLigar>()),
  carregarContextoParaLigar: async () => estado.contexto,
}));
vi.mock("@/app/api/v1/agenda/agendamentos/_handler", () => ({
  alterarAgendamentoHandler: async (_db: unknown, _ctx: unknown, input: { id: string }) => {
    estado.confirmados.push(input.id);
    return {};
  },
}));
vi.mock("@/lib/audit", () => ({ audit: async (e: Record<string, unknown>) => void estado.auditorias.push(e) }));
vi.mock("@/lib/leads/activity-emitter", () => ({
  emitLeadActivity: async (_db: unknown, a: Record<string, unknown>) => {
    estado.atividades.push(a);
    return { ok: true };
  },
}));
vi.mock("@/lib/tarefas/criar-tarefa", () => ({
  criarTarefaInterna: async (_db: unknown, t: Record<string, unknown>) => {
    estado.tarefas.push(t);
    return { ok: true, tarefa_id: `tarefa-${estado.tarefas.length}`, assigned_to: null };
  },
}));
vi.mock("@/lib/routing/eligibles", () => ({ loadEligibleAttendants: async () => estado.livres }));

import { concluirLigacaoDaIa } from "./concluir";
import { END_REASON_IA_RECUSADA, rodarFilaDaLigacaoIa } from "./discar";
import { pedirLigacaoDaIa } from "./pedir";

/** Um Supabase de mentira: eq/neq/lte/gte/order/limit, select, insert e update. */
function bancoFalso(tabelas: Record<string, Linha[]>) {
  let seq = 0;
  const from = (nome: string) => {
    const linhas = (tabelas[nome] ??= []);
    const filtros: Array<(l: Linha) => boolean> = [];
    let op: "select" | "update" | "insert" = "select";
    let patch: Linha = {};
    let novas: Linha[] = [];
    let limite = Infinity;
    let ordem: { col: string; asc: boolean } | null = null;
    const alvo = () => {
      let r = linhas.filter((l) => filtros.every((f) => f(l)));
      if (ordem) {
        const { col, asc } = ordem;
        r = [...r].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (asc ? 1 : -1));
      }
      return r.slice(0, limite);
    };
    const executar = () => {
      if (op === "insert") {
        for (const n of novas) linhas.push({ id: `id-${++seq}`, ...n });
        return linhas.slice(-novas.length);
      }
      const r = alvo();
      if (op === "update") for (const l of r) Object.assign(l, patch);
      return r;
    };
    const q = {
      select: () => q,
      insert: (l: Linha | Linha[]) => ((op = "insert"), (novas = Array.isArray(l) ? l : [l]), q),
      update: (p: Linha) => ((op = "update"), (patch = p), q),
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
      neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), q),
      lte: (c: string, v: string) => (filtros.push((l) => String(l[c]) <= v), q),
      gte: (c: string, v: string) => (filtros.push((l) => String(l[c]) >= v), q),
      or: () => q,
      order: (col: string, o?: { ascending?: boolean }) => ((ordem = { col, asc: o?.ascending !== false }), q),
      limit: (n: number) => ((limite = n), q),
      single: async () => {
        const r = executar();
        return r[0] ? { data: { ...r[0] }, error: null } : { data: null, error: { message: "não achou" } };
      },
      maybeSingle: async () => {
        const r = executar();
        return { data: r[0] ? { ...r[0] } : null, error: null };
      },
      then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: executar(), error: null }).then(ok),
    };
    return q;
  };
  return { from } as never;
}

const AGORA = new Date("2026-11-03T12:30:00Z"); // terça, 9h30 em São Paulo

function contexto(parcial: Partial<ContextoParaLigar["fatos"]> = {}): ContextoParaLigar {
  return {
    fatos: {
      empresaOperante: true,
      agenteDeVozId: "agente-voz",
      troncoEndpoint: "org-1-trunk-endpoint",
      negocio: { id: "negocio-1" },
      contato: {
        id: "contato-1",
        phone_number: "+5511999990000",
        is_blocked: false,
        is_personal: false,
        is_anonymized: false,
        kind: "person",
        consent: {},
        name: "Ana",
        display_name: null,
      },
      ligacoesDaIaHoje: 0,
      maxPorDia: 1,
      ...parcial,
    },
    config: { janela: JANELA_PADRAO, max_por_dia: 1, na_recuperacao: false, pausa_por_resultado: { sem_interesse: 30, numero_errado: 365 } },
    fuso: "America/Sao_Paulo",
    empresa: "Empresa Beta",
    negocio: { id: "negocio-1", title: "Mentoria", status: "open", stage_id: null, owner_user_id: null, contact_id: "contato-1" },
    etapa: null,
    troncoDiscagem: "PJSIP/org-1-trunk-endpoint",
  };
}

beforeEach(() => {
  estado.contexto = contexto();
  estado.confirmados = [];
  estado.tarefas = [];
  estado.atividades = [];
  estado.auditorias = [];
  estado.livres = [];
});

describe("pedir a ligação da IA", () => {
  it("põe na fila com o motivo e devolve a mesma ligação a quem pedir de novo", async () => {
    const tabelas: Record<string, Linha[]> = { voice_calls: [] };
    const admin = bancoFalso(tabelas);
    const pedido = {
      organizationId: "org-1",
      leadId: "negocio-1",
      motivo: "retomar" as const,
      pedidaPor: { tipo: "usuario" as const, id: "u1" },
      agora: AGORA,
    };
    const r1 = await pedirLigacaoDaIa(admin, pedido);
    expect(r1).toMatchObject({ ok: true, jaEstavaNaFila: false, agendadaPara: AGORA.toISOString() });
    expect(tabelas.voice_calls![0]).toMatchObject({
      status: "starting",
      handled_by: "ai",
      direction: "outbound",
      peer_phone: "+5511999990000",
      metadata: { ligacao_ia: { motivo: "retomar", pedida_por: { tipo: "usuario", id: "u1" } } },
    });
    const r2 = await pedirLigacaoDaIa(admin, pedido);
    expect(r2).toMatchObject({ ok: true, jaEstavaNaFila: true });
    expect(tabelas.voice_calls).toHaveLength(1);
  });

  it("pedido fora do horário entra na fila para a próxima abertura", async () => {
    const tabelas: Record<string, Linha[]> = { voice_calls: [] };
    const r = await pedirLigacaoDaIa(bancoFalso(tabelas), {
      organizationId: "org-1",
      leadId: "negocio-1",
      motivo: "retomar",
      pedidaPor: { tipo: "automacao", id: "regra-1" },
      agora: new Date("2026-11-03T15:00:00Z"), // 12h em SP, na pausa
    });
    expect(r).toMatchObject({ ok: true, agendadaPara: "2026-11-03T17:00:00.000Z" }); // 14h em SP
  });

  it("contato que pediu para sair não entra na fila", async () => {
    estado.contexto = contexto({ contato: { ...contexto().fatos.contato!, is_blocked: true } });
    const tabelas: Record<string, Linha[]> = { voice_calls: [] };
    const r = await pedirLigacaoDaIa(bancoFalso(tabelas), {
      organizationId: "org-1",
      leadId: "negocio-1",
      motivo: "retomar",
      pedidaPor: { tipo: "usuario", id: "u1" },
      agora: AGORA,
    });
    expect(r).toMatchObject({ ok: false, motivo: "contato_bloqueado" });
    expect(tabelas.voice_calls).toHaveLength(0);
  });
});

/** O canal é UUID, como todo caminho grava (migration 9961). */
const CANAL = "4b0d1f0e-2222-4c4c-8888-000000000001";

function naFila(extra: Linha = {}): Linha {
  return {
    id: "ligacao-1",
    organization_id: "org-1",
    lead_id: "negocio-1",
    provider: "sip",
    handled_by: "ai",
    direction: "outbound",
    status: "starting",
    started_at: "2026-11-03T12:00:00.000Z",
    asterisk_channel_id: CANAL,
    metadata: {
      ligacao_ia: {
        motivo: "confirmar_agenda",
        agendada_para: "2026-11-03T12:00:00.000Z",
        pedida_em: "2026-11-03T11:00:00.000Z",
        pedida_por: { tipo: "usuario", id: "u1" },
        appointment_id: "4b0d1f0e-1111-4c4c-8888-000000000001",
      },
    },
    ...extra,
  };
}

describe("a fila do agente de voz", () => {
  it("canal fora do formato de UUID: não disca, a linha termina como falha", async () => {
    const tabelas: Record<string, Linha[]> = {
      voice_calls: [naFila({ asterisk_channel_id: "abc,voice-agent:9092" })],
    };
    const discagens: unknown[] = [];
    const r = await rodarFilaDaLigacaoIa(bancoFalso(tabelas), {
      originar: async (p: unknown) => void discagens.push(p),
      agora: AGORA,
    });
    expect(r).toMatchObject({ discadas: 0, falharam: 1 });
    expect(discagens).toEqual([]);
    expect(tabelas.voice_calls![0]).toMatchObject({ status: "ended", end_reason: "failed" });
  });

  it("disca uma vez só, com o tronco e o número do contato", async () => {
    const tabelas: Record<string, Linha[]> = { voice_calls: [naFila()] };
    const discagens: unknown[] = [];
    const admin = bancoFalso(tabelas);
    const originar = async (p: unknown) => void discagens.push(p);
    const r = await rodarFilaDaLigacaoIa(admin, { originar, agora: AGORA });
    expect(r).toMatchObject({ discadas: 1 });
    expect(discagens).toEqual([
      {
        toNumber: "+5511999990000",
        trunkEndpoint: "PJSIP/org-1-trunk-endpoint",
        channelId: CANAL,
        callerLabel: "ai",
        ligacaoId: "ligacao-1",
        organizationId: "org-1",
        leadId: "negocio-1",
      },
    ]);
    expect(tabelas.voice_calls![0]).toMatchObject({ status: "ringing", started_at: AGORA.toISOString() });
    // Segunda rodada: a linha já não está em `starting`, ninguém disca de novo.
    await rodarFilaDaLigacaoIa(admin, { originar, agora: AGORA });
    expect(discagens).toHaveLength(1);
  });

  it("duas rodadas ao mesmo tempo (dois processos) ligam uma vez só", async () => {
    const tabelas: Record<string, Linha[]> = { voice_calls: [naFila()] };
    const discagens: unknown[] = [];
    const admin = bancoFalso(tabelas);
    const originar = async (p: unknown) => void discagens.push(p);
    await Promise.all([
      rodarFilaDaLigacaoIa(admin, { originar, agora: AGORA }),
      rodarFilaDaLigacaoIa(admin, { originar, agora: AGORA }),
    ]);
    expect(discagens).toHaveLength(1);
  });

  it("fora do horário volta para a fila com a próxima abertura", async () => {
    const tabelas: Record<string, Linha[]> = { voice_calls: [naFila()] };
    const agora = new Date("2026-11-03T21:00:00Z"); // 18h em SP
    const r = await rodarFilaDaLigacaoIa(bancoFalso(tabelas), { originar: async () => undefined, agora });
    expect(r).toMatchObject({ adiadas: 1, discadas: 0 });
    expect(tabelas.voice_calls![0]).toMatchObject({ status: "starting", started_at: "2026-11-04T11:30:00.000Z" });
  });

  it("quem pediu para não receber ligação enquanto esperava na fila não é ligado", async () => {
    estado.contexto = contexto({ contato: { ...contexto().fatos.contato!, consent: { ligacao: { declined_at: "x" } } } });
    const tabelas: Record<string, Linha[]> = { voice_calls: [naFila()] };
    const originar = vi.fn();
    const r = await rodarFilaDaLigacaoIa(bancoFalso(tabelas), { originar, agora: AGORA });
    expect(r).toMatchObject({ recusadas: 1 });
    expect(originar).not.toHaveBeenCalled();
    expect(tabelas.voice_calls![0]).toMatchObject({
      status: "ended",
      end_reason: END_REASON_IA_RECUSADA,
      metadata: { ligacao_ia: { resultado: "recusada", motivo_da_recusa: "recusou_ligacao" } },
    });
  });

  it("erro do Asterisk termina a ligação como falha, sem travar a fila", async () => {
    const tabelas: Record<string, Linha[]> = { voice_calls: [naFila()] };
    const r = await rodarFilaDaLigacaoIa(bancoFalso(tabelas), {
      originar: async () => {
        throw new Error("ARI 404");
      },
      agora: AGORA,
    });
    expect(r).toMatchObject({ falharam: 1 });
    expect(tabelas.voice_calls![0]).toMatchObject({ status: "ended", end_reason: "failed" });
  });
});

describe("a conclusão da ligação", () => {
  const ligacao = (tabelas: Record<string, Linha[]>) => {
    const l = naFila({ status: "ended", contact_id: "contato-1", ai_agent_id: "agente-voz" });
    tabelas.voice_calls = [l];
    return {
      id: "ligacao-1",
      organization_id: "org-1",
      lead_id: "negocio-1",
      contact_id: "contato-1",
      ai_agent_id: "agente-voz",
      metadata: l.metadata as Linha,
    };
  };

  it("confirmou: confirma o horário e escreve na ficha", async () => {
    const tabelas: Record<string, Linha[]> = {};
    const r = await concluirLigacaoDaIa(
      bancoFalso(tabelas),
      {
        ligacao: ligacao(tabelas),
        atendeu: true,
        turnos: [{ speaker: "customer", text: "Vou sim" }],
        registroDaIa: { resultado: "confirmou" },
        duracaoMs: 61_000,
        agora: AGORA,
      },
      { resumir: async () => ({ resumo: "Ana confirmou.", resultado: "confirmou" }) },
    );
    expect(r).toEqual({ resultado: "confirmou", tarefaId: null });
    expect(estado.confirmados).toEqual(["4b0d1f0e-1111-4c4c-8888-000000000001"]);
    expect(estado.atividades[0]).toMatchObject({
      type: "voice_call",
      leadId: "negocio-1",
      reason: "Ligação da IA (confirmar o horário marcado): confirmou. Ana confirmou.",
      payload: { resultado: "confirmou", duracao_s: 61 },
    });
    expect(tabelas.voice_calls![0]).toMatchObject({ metadata: { ligacao_ia: { resultado: "confirmou", resumo: "Ana confirmou." } } });
  });

  it("pediu humano: tarefa de retorno para a pessoa livre com menos conversas", async () => {
    estado.livres = [
      { userId: "sdr-cheia", currentLoad: 5, lastAssignedAt: null },
      { userId: "sdr-livre", currentLoad: 1, lastAssignedAt: null },
    ];
    const tabelas: Record<string, Linha[]> = { crm_leads: [{ id: "negocio-1", organization_id: "org-1", owner_user_id: null }] };
    const r = await concluirLigacaoDaIa(
      bancoFalso(tabelas),
      {
        ligacao: ligacao(tabelas),
        atendeu: true,
        turnos: [{ speaker: "customer", text: "Quero falar com alguém" }],
        registroDaIa: { resultado: "pediu_humano", observacao: "Prefere à tarde" },
        duracaoMs: 30_000,
        agora: AGORA,
      },
      { resumir: async () => null },
    );
    expect(r?.tarefaId).toBe("tarefa-1");
    expect(estado.tarefas[0]).toMatchObject({ atribuirA: { usuario_id: "sdr-livre" }, prioridade: "high", descricao: "Prefere à tarde" });
    expect(estado.confirmados).toEqual([]);
  });

  it("não quer mais ligação: anota a recusa só de ligação e audita como LGPD", async () => {
    const tabelas: Record<string, Linha[]> = {
      contacts: [{ id: "contato-1", organization_id: "org-1", consent: { marketing: { granted_at: null } } }],
    };
    await concluirLigacaoDaIa(
      bancoFalso(tabelas),
      {
        ligacao: ligacao(tabelas),
        atendeu: true,
        turnos: [{ speaker: "customer", text: "Não me liga mais" }],
        registroDaIa: { resultado: "nao_ligar_mais" },
        duracaoMs: 10_000,
        agora: AGORA,
      },
      { resumir: async () => null },
    );
    expect(tabelas.contacts![0]!.consent).toEqual({
      marketing: { granted_at: null },
      ligacao: { declined_at: AGORA.toISOString(), source: "ligacao_ia", voice_call_id: "ligacao-1" },
    });
    expect(estado.auditorias[0]).toMatchObject({ action: "lgpd.consent_changed", resourceId: "contato-1" });
  });

  it("número confirmado: etiqueta e data no contato, tirando a etiqueta de errado", async () => {
    const tabelas: Record<string, Linha[]> = {
      contacts: [{ id: "contato-1", organization_id: "org-1", tags: ["vip", "telefone errado"], custom_fields: { cpf_final: "12" } }],
    };
    await concluirLigacaoDaIa(
      bancoFalso(tabelas),
      {
        ligacao: ligacao(tabelas),
        atendeu: true,
        turnos: [{ speaker: "customer", text: "Sou eu" }],
        registroDaIa: { resultado: "numero_confirmado" },
        duracaoMs: 20_000,
        agora: AGORA,
      },
      { resumir: async () => null },
    );
    expect(tabelas.contacts![0]).toMatchObject({
      tags: ["vip", "telefone validado"],
      custom_fields: { cpf_final: "12", telefone_validado: { resultado: "numero_confirmado", em: AGORA.toISOString(), voice_call_id: "ligacao-1" } },
    });
  });

  it("pesquisa NPS: a nota fica no contato e nota baixa vira tarefa de retorno", async () => {
    estado.livres = [{ userId: "sdr-livre", currentLoad: 0, lastAssignedAt: null }];
    const tabelas: Record<string, Linha[]> = {
      contacts: [{ id: "contato-1", organization_id: "org-1", custom_fields: {} }],
      crm_leads: [{ id: "negocio-1", organization_id: "org-1", owner_user_id: null }],
    };
    const r = await concluirLigacaoDaIa(
      bancoFalso(tabelas),
      {
        ligacao: ligacao(tabelas),
        atendeu: true,
        turnos: [{ speaker: "customer", text: "Dou nota 4, demoraram" }],
        registroDaIa: { resultado: "nps_respondido", observacao: "Demora no atendimento" },
        duracaoMs: 40_000,
        agora: AGORA,
        extras: { notaNps: 4 },
      },
      { resumir: async () => null },
    );
    expect(tabelas.contacts![0]!.custom_fields).toMatchObject({ nps: { nota: 4, motivo: "Demora no atendimento" } });
    expect(r?.tarefaId).toBe("tarefa-1");
    expect(estado.tarefas[0]!.titulo).toContain("nota baixa na pesquisa");
  });

  it("acordo fechado na cobrança vira tarefa para confirmar o acordo", async () => {
    estado.livres = [{ userId: "sdr-livre", currentLoad: 0, lastAssignedAt: null }];
    const tabelas: Record<string, Linha[]> = { crm_leads: [{ id: "negocio-1", organization_id: "org-1", owner_user_id: null }] };
    await concluirLigacaoDaIa(
      bancoFalso(tabelas),
      {
        ligacao: ligacao(tabelas),
        atendeu: true,
        turnos: [{ speaker: "customer", text: "Pago em 3 vezes" }],
        registroDaIa: { resultado: "acordo_fechado", observacao: "3x de R$ 100, primeira dia 20" },
        duracaoMs: 90_000,
        agora: AGORA,
      },
      { resumir: async () => null },
    );
    expect(estado.tarefas[0]).toMatchObject({ descricao: "3x de R$ 100, primeira dia 20" });
    expect(estado.tarefas[0]!.titulo).toContain("Confirmar o acordo");
  });

  it("ninguém atendeu: linha de 'sem resposta' na ficha, sem resumo e sem efeito", async () => {
    const tabelas: Record<string, Linha[]> = {};
    const resumir = vi.fn();
    const r = await concluirLigacaoDaIa(
      bancoFalso(tabelas),
      { ligacao: ligacao(tabelas), atendeu: false, turnos: [], registroDaIa: null, duracaoMs: null, agora: AGORA },
      { resumir },
    );
    expect(r?.resultado).toBe("nao_atendeu");
    expect(resumir).not.toHaveBeenCalled();
    expect(estado.atividades[0]).toMatchObject({ type: "voice_call_unanswered" });
  });

  it("ligação que não é da IA não é tocada", async () => {
    const r = await concluirLigacaoDaIa(
      bancoFalso({}),
      {
        ligacao: { id: "x", organization_id: "org-1", lead_id: null, contact_id: null, ai_agent_id: null, metadata: {} },
        atendeu: true,
        turnos: [],
        registroDaIa: null,
        duracaoMs: 1,
        agora: AGORA,
      },
      { resumir: async () => null },
    );
    expect(r).toBeNull();
    expect(estado.atividades).toHaveLength(0);
  });
});
