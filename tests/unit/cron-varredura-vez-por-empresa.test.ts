import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AS VARREDURAS DE CRON DÃO VEZ A CADA EMPRESA.
 *
 * Três crons do scheduler liam com um teto GLOBAL: o lembrete de tarefa (200,
 * ordenado por prazo), a devolução do atendimento humano ao agente e a
 * devolução ao rodízio (500 cada, sem ordem). Uma empresa com muitas linhas na
 * janela tomava a rodada inteira, e a linha vencida de outra empresa não era
 * lida. O que se mede aqui, com duas ou três empresas:
 *
 *   - a empresa pequena é lida mesmo quando a grande passa do teto;
 *   - dentro da mesma empresa a leitura é em ordem (a mais antiga primeiro), e
 *     no lembrete ela pagina até acabar: tarefa já avisada não esconde a seguinte;
 *   - o teto por empresa existe e a rodada diz quando bateu nele.
 */

const SEGREDO = "segredo-do-cron";

const devolver = vi.fn();
const auditar = vi.fn();
const pushes = vi.fn();

vi.mock("@/lib/env", () => ({ env: { INTERNAL_CRON_SECRET: "segredo-do-cron", INTERNAL_SECRET: "" } }));
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => auditar(...a) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));
vi.mock("@/lib/escalacao/retomada", () => ({ devolverAtendimentoAoAgente: (...a: unknown[]) => devolver(...a) }));
vi.mock("@/lib/notifications/web_push", () => ({ enviarPushAoUsuario: (...a: unknown[]) => pushes(...a) }));
vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: vi.fn() }));
vi.mock("@/lib/automation/start-conversation", () => ({
  ensureConversation: vi.fn(),
  sessaoProntaParaEnvio: vi.fn(async () => null),
}));
vi.mock("@/lib/automation/throttle", () => ({ espacarEnvio: vi.fn() }));
vi.mock("@/lib/channels/contato-por-telefone", () => ({ contatosDonosDosExtras: vi.fn(async () => new Map()) }));
vi.mock("@/lib/organizacao/operante", () => ({
  idsDeOrgsParadas: vi.fn(async () => []),
  OrgNaoOperanteError: class extends Error {},
}));

type Linha = Record<string, unknown>;
let tabelas: Record<string, Linha[]>;
/** Cada `in(coluna, ids)` pedido, por tabela: é o que a rodada chegou a ler. */
let pedidosIn: Array<{ tabela: string; coluna: string; valores: unknown[] }>;

/** O mínimo do PostgREST que as três rodadas usam, sobre tabelas em memória. */
function bancoEmMemoria() {
  class Consulta {
    private filtros: Array<(l: Linha) => boolean> = [];
    private ordens: Array<{ col: string; asc: boolean; nullsFirst: boolean }> = [];
    private inicio = 0;
    private fim = Infinity;
    private inserir: Linha | null = null;
    constructor(private tabela: string) {}
    select() { return this; }
    insert(l: Linha) { this.inserir = l; return this; }
    eq(c: string, v: unknown) { this.filtros.push((l) => l[c] === v); return this; }
    in(c: string, vs: unknown[]) {
      pedidosIn.push({ tabela: this.tabela, coluna: c, valores: vs });
      this.filtros.push((l) => vs.includes(l[c]));
      return this;
    }
    is(c: string, v: unknown) { this.filtros.push((l) => (l[c] ?? null) === v); return this; }
    not(c: string, op: string, v: unknown) {
      // `settings->routing->x` navega no jsonb, como o PostgREST.
      const valor = (l: Linha) =>
        c.split("->").slice(1).reduce<unknown>((o, k) => (o as Linha | null)?.[k] ?? null, l[c.split("->")[0]!]);
      if (op === "is" && v === null) this.filtros.push((l) => (valor(l) ?? null) !== null);
      return this;
    }
    gte(c: string, v: string) { this.filtros.push((l) => String(l[c]) >= v); return this; }
    lte(c: string, v: string) { this.filtros.push((l) => String(l[c]) <= v); return this; }
    // O `or` das rodadas de devolução é a fatia que elas já cortam em memória.
    or() { return this; }
    order(col: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) {
      this.ordens.push({ col, asc: o.ascending !== false, nullsFirst: o.nullsFirst ?? o.ascending === false });
      return this;
    }
    range(a: number, b: number) { this.inicio = a; this.fim = b + 1; return this; }
    limit(n: number) { this.fim = this.inicio + n; return this; }
    private rodar(): Linha[] {
      if (this.inserir) {
        (tabelas[this.tabela] ??= []).push(this.inserir);
        return [this.inserir];
      }
      const linhas = (tabelas[this.tabela] ?? []).filter((l) => this.filtros.every((f) => f(l)));
      // Sem `order`, a ordem é a da inserção: o banco não promete nenhuma.
      const ordenadas = [...linhas].sort((x, y) => {
        for (const { col, asc, nullsFirst } of this.ordens) {
          const a = x[col] ?? null;
          const b = y[col] ?? null;
          if (a === b) continue;
          if (a === null) return nullsFirst ? -1 : 1;
          if (b === null) return nullsFirst ? 1 : -1;
          return (String(a) < String(b) ? -1 : 1) * (asc ? 1 : -1);
        }
        return 0;
      });
      return ordenadas.slice(this.inicio, this.fim);
    }
    async maybeSingle() { return { data: this.rodar()[0] ?? null, error: null }; }
    then<A, B>(ok?: ((v: { data: unknown; error: null }) => A) | null, erro?: ((e: unknown) => B) | null) {
      return Promise.resolve({ data: this.rodar(), error: null }).then(ok, erro);
    }
  }
  return {
    from: (t: string) => new Consulta(t),
    rpc: async () => ({ data: null, error: null }),
    auth: { admin: { getUserById: async () => ({ data: { user: { user_metadata: {} } }, error: null }) } },
  };
}

let banco: ReturnType<typeof bancoEmMemoria>;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => banco }));

const ORG_A = "aaaaaaaa-0000-4000-8000-000000000000";
const ORG_B = "bbbbbbbb-0000-4000-8000-000000000000";
const ORG_C = "cccccccc-0000-4000-8000-000000000000";
const SESSAO = "dddddddd-0000-4000-8000-000000000000";
const uuid = (prefixo: string, i: number) => `${prefixo}-${String(i).padStart(12, "0")}`;

beforeEach(() => {
  devolver.mockReset();
  auditar.mockReset();
  pushes.mockReset();
  pedidosIn = [];
  banco = bancoEmMemoria();
});

/* ───────────── lembrete de tarefa ───────────── */

describe("lembrete de tarefa: leitura por empresa, paginada até acabar", () => {
  const AGORA = Date.now();
  const em = (min: number) => new Date(AGORA + min * 60_000).toISOString();
  const tarefa = (org: string, id: string, dono: string, minutos: number): Linha => ({
    id,
    organization_id: org,
    assigned_to: dono,
    due_date: em(minutos),
    status: "pending",
    title: id,
  });

  beforeEach(() => {
    const A = Array.from({ length: 1_100 }, (_, i) => tarefa(ORG_A, uuid("a0000000-0000-4000-8000", i), "user-a", 10));
    // C: 250 já avisadas, com prazo antes da que ainda não foi.
    const cAvisadas = Array.from({ length: 250 }, (_, i) =>
      tarefa(ORG_C, uuid("c0000000-0000-4000-8000", i), "user-c", 15),
    );
    tabelas = {
      organizations: [{ id: ORG_A }, { id: ORG_B }, { id: ORG_C }],
      crm_tasks: [
        ...A,
        ...cAvisadas,
        tarefa(ORG_B, "b-unica", "user-b", 30),
        tarefa(ORG_C, "c-nova", "user-c", 40),
      ],
      user_organizations: [
        { organization_id: ORG_A, user_id: "user-a", revoked_at: null },
        { organization_id: ORG_B, user_id: "user-b", revoked_at: null },
        { organization_id: ORG_C, user_id: "user-c", revoked_at: null },
      ],
      agent_inbox_items: cAvisadas.map((t) => ({
        kind: "task_due",
        ref_id: t.id,
        para_user_id: "user-c",
        task_reminder_due_at: t.due_date,
      })),
    };
  });

  async function rodarLembrete() {
    const { GET } = await import("@/app/api/v1/cron/task-reminder/route");
    const res = await GET(
      new NextRequest("http://local/api/v1/cron/task-reminder", { headers: { authorization: `Bearer ${SEGREDO}` } }),
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { data: { examinadas: number; avisadas: number; pulados: Record<string, number> } })
      .data;
  }

  const avisadasAgora = () =>
    new Set(
      (tabelas.agent_inbox_items ?? [])
        .filter((i) => i.organization_id !== undefined)
        .map((i) => i.ref_id as string),
    );

  it("a empresa pequena é avisada mesmo com a grande passando do teto", async () => {
    await rodarLembrete();
    expect(avisadasAgora().has("b-unica")).toBe(true);
  });

  it("dentro da empresa, a tarefa já avisada não esconde a seguinte", async () => {
    await rodarLembrete();
    expect(avisadasAgora().has("c-nova")).toBe(true);
  });

  it("a empresa grande tem teto próprio, e a rodada diz que bateu nele", async () => {
    const r = await rodarLembrete();
    expect(r.examinadas).toBe(1_000 + 1 + 251);
    expect(r.pulados.empresa_no_limite).toBe(1);
  });
});

/* ───────────── devolução do atendimento humano ───────────── */

describe("devolução ao agente: leitura por empresa, a mais antiga primeiro", () => {
  const min = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
  const conversa = (org: string, id: string, minutosParada: number): Linha => ({
    id,
    organization_id: org,
    channel_session_id: SESSAO,
    status: "pending",
    assignee_kind: "user",
    assigned_to_user_id: null,
    assigned_at: null,
    bot_silenced_until: "infinity",
    last_handoff_at: min(minutosParada),
    last_outbound_at: null,
    status_changed_at: min(minutosParada),
    is_group: false,
  });

  beforeEach(() => {
    devolver.mockImplementation(async (_deps: unknown, input: { conversationId: string }) => ({
      ok: true,
      conversationId: input.conversationId,
      jaEstavaComOAgente: false,
    }));
    tabelas = {
      organizations: [
        { id: ORG_A, settings: { routing: { handoff_return_after_minutes: 60 } } },
        { id: ORG_B, settings: { routing: { handoff_return_after_minutes: 60 } } },
      ],
      conversations: [
        // A: 600 recentes e, por último na inserção, a vencida mais antiga.
        ...Array.from({ length: 600 }, (_, i) => conversa(ORG_A, uuid("a1000000-0000-4000-8000", i), 5)),
        conversa(ORG_A, "a-vencida", 300),
        conversa(ORG_B, "b-vencida", 120),
      ],
      ai_agents: [ORG_A, ORG_B].map((org) => ({
        organization_id: org,
        published_version_id: "v",
        archived_at: null,
        ai_agent_versions: { channel_session_id: SESSAO, status: "published" },
      })),
      ai_routers: [],
    };
  });

  async function devolvidas() {
    const { devolverHandoffsVencidos } = await import("@/app/api/v1/cron/handoff-devolucao/route");
    const r = await devolverHandoffsVencidos(banco as never, "req");
    const ids = devolver.mock.calls.map((c) => (c[1] as { conversationId: string }).conversationId);
    return { r, ids };
  }

  it("a vencida da empresa pequena é devolvida mesmo com a grande passando do teto", async () => {
    const { ids } = await devolvidas();
    expect(ids).toContain("b-vencida");
  });

  it("dentro da empresa, a mais antiga entra na leitura antes das recentes", async () => {
    const { ids } = await devolvidas();
    expect(ids).toContain("a-vencida");
  });

  it("a rodada diz quantas empresas bateram no teto", async () => {
    const { r } = await devolvidas();
    expect(r.empresas_no_limite).toBe(1);
    expect(r.examinadas).toBe(500 + 1);
  });
});

/* ───────────── devolução ao rodízio ───────────── */

describe("devolução ao rodízio: leitura por empresa, a entrega mais antiga primeiro", () => {
  const min = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
  const conversa = (org: string, id: string, minutosDesdeAEntrega: number): Linha => ({
    id,
    organization_id: org,
    status: "claimed",
    assigned_to_user_id: "user-x",
    assigned_at: min(minutosDesdeAEntrega),
    metadata: {},
    is_group: false,
  });

  beforeEach(() => {
    tabelas = {
      organizations: [
        { id: ORG_A, settings: { routing: { unanswered_return_minutes: 30 } } },
        { id: ORG_B, settings: { routing: { unanswered_return_minutes: 30 } } },
      ],
      conversations: [
        ...Array.from({ length: 600 }, (_, i) => conversa(ORG_A, uuid("a2000000-0000-4000-8000", i), 5)),
        conversa(ORG_A, "a-antiga", 300),
        conversa(ORG_B, "b-entregue", 60),
      ],
      conversation_assignment_events: [],
      messages: [],
    };
  });

  async function lidas() {
    const { devolverConversasAoRodizio } = await import("@/app/api/v1/cron/rodizio-devolucao/route");
    const r = await devolverConversasAoRodizio(banco as never, "req");
    const ids = new Set(
      pedidosIn
        .filter((p) => p.tabela === "conversation_assignment_events" && p.coluna === "conversation_id")
        .flatMap((p) => p.valores as string[]),
    );
    return { r, ids };
  }

  it("a conversa da empresa pequena é lida mesmo com a grande passando do teto", async () => {
    const { ids } = await lidas();
    expect(ids.has("b-entregue")).toBe(true);
  });

  it("dentro da empresa, a entrega mais antiga entra na leitura", async () => {
    const { ids } = await lidas();
    expect(ids.has("a-antiga")).toBe(true);
  });

  it("a rodada diz quantas empresas bateram no teto", async () => {
    const { r } = await lidas();
    expect(r.empresas_no_limite).toBe(1);
    expect(r.examinadas).toBe(500 + 1);
  });
});
