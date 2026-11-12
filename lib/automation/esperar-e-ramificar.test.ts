/**
 * Nautilus: esperar e ramificar (sim/não) nas automações.
 *
 * Quatro portas, um teste cada bloco: o schema (forma da árvore e as travas que
 * agora descem nos caminhos), o segredo do webhook dentro de um caminho, o
 * desenho (ida e volta com ramificação) e o percurso do motor (caminho certo,
 * parada na espera, retomada do lugar gravado).
 *
 *     npx vitest run lib/automation/esperar-e-ramificar.test.ts
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const executados: Array<{ tipo: string; config: Record<string, unknown> }> = [];
vi.mock("@/lib/automation/actions", () => ({
  getAction: (tipo: string) => ({
    type: tipo,
    execute: async (_ctx: unknown, config: Record<string, unknown>) => {
      executados.push({ tipo, config });
      return { type: tipo, status: "success" };
    },
  }),
}));

import {
  MENSAGEM_DO_LACO_DE_LEAD,
  MENSAGEM_DO_RODIZIO_FORA_DO_LUGAR,
  createAutomationRuleSchema,
  PROBLEMAS_DO_FLUXO,
} from "@/lib/schemas/webhooks";
import { encryptRuleActionSecrets } from "@/lib/webhooks/secrets";
import { regrasQueApontamPara } from "@/lib/pipelines/pipeline-editing";
import type { EventRow } from "@/lib/event-log/dispatcher";

import {
  PROBLEMAS,
  RECUSAS_DE_LIGACAO,
  SAIDA_DEPOIS,
  desenhoDaRegra,
  inserirDepois,
  ligar,
  organizar,
  percorrer,
  validarDesenho,
  type RegraGravada,
} from "./desenho-da-regra";
import { acoesQueRodamAgora, executarFluxo } from "./fluxo";
import { statusDaExecucao } from "./engine";
import {
  cadaAcao,
  caminhoDaChave,
  chaveDoCaminho,
  listaDoCaminho,
  minutosDaEspera,
  temPassoDeFluxo,
  type AcaoCrua,
} from "./passos";
import type { ActionResultDetail } from "./types";

const U = (n: number) => `${String(n).repeat(8).slice(0, 8)}-1111-4111-8111-111111111111`;
const CANAL = U(1);
const FUNIL = U(2);
const ETAPA = U(3);

const tag = (t: string) => ({ type: "add_tag", config: { tags: [t] } });
const msg = (texto: string) => ({ type: "send_whatsapp_message", config: { channel_session_id: CANAL, template: texto } });
const esperar = (quantidade: number, unidade = "dias") => ({ type: "esperar", config: { quantidade, unidade } });
const se = (sim: AcaoCrua[], nao: AcaoCrua[], valor = "sim") => ({
  type: "se",
  config: {
    combinar: "todas",
    condicoes: [{ field: "fluxo.cliente_respondeu", op: "eq", value: valor }],
    sim,
    nao,
  },
});

/** O caso de uso que motivou tudo: boas-vindas, espera 1 dia, se respondeu marca, senão lembra. */
const LEMBRETE: AcaoCrua[] = [msg("Oi!"), esperar(1), se([tag("respondeu")], [msg("Viu minha mensagem?"), tag("sem-resposta")])];

const regra = (actions: unknown[], trigger_event = "lead.created") => ({
  name: "Lembrete",
  trigger_event,
  conditions: [],
  actions,
});

describe("caminhos", () => {
  it("o caminho vai e volta como texto e aponta a lista certa", () => {
    expect(chaveDoCaminho([2, "nao", 0])).toBe("2.nao.0");
    expect(caminhoDaChave("2.nao.0")).toEqual([2, "nao", 0]);
    expect(caminhoDaChave("2.talvez.0")).toBeNull();
    expect(caminhoDaChave("2.sim")).toBeNull();
    const alvo = listaDoCaminho(LEMBRETE, [2, "nao", 1]);
    expect(alvo?.lista[alvo.indice]).toEqual(tag("sem-resposta"));
  });

  it("cadaAcao desce nos dois caminhos e deixa de fora os passos de fluxo", () => {
    expect(cadaAcao(LEMBRETE).map((a) => a.type)).toEqual([
      "send_whatsapp_message",
      "add_tag",
      "send_whatsapp_message",
      "add_tag",
    ]);
    expect(temPassoDeFluxo(LEMBRETE)).toBe(true);
    expect(temPassoDeFluxo([tag("a")])).toBe(false);
  });

  it("a espera vai de 1 minuto a 30 dias", () => {
    expect(minutosDaEspera({ quantidade: 1, unidade: "minutos" })).toBe(1);
    expect(minutosDaEspera({ quantidade: 2, unidade: "horas" })).toBe(120);
    expect(minutosDaEspera({ quantidade: 30, unidade: "dias" })).toBe(43200);
    expect(minutosDaEspera({ quantidade: 31, unidade: "dias" })).toBeNull();
    expect(minutosDaEspera({ quantidade: 0, unidade: "dias" })).toBeNull();
    expect(minutosDaEspera({ quantidade: 1, unidade: "semanas" })).toBeNull();
  });
});

describe("schema: a forma da árvore", () => {
  it("aceita espera e ramificação com caminhos", () => {
    expect(createAutomationRuleSchema.safeParse(regra(LEMBRETE)).success).toBe(true);
  });

  const recusa = (actions: unknown[], trigger = "lead.created") => {
    const r = createAutomationRuleSchema.safeParse(regra(actions, trigger));
    expect(r.success).toBe(false);
    return r.success ? [] : r.error.issues;
  };

  it("espera no fim da lista não faz nada e é recusada, também dentro de um caminho", () => {
    expect(recusa([tag("a"), esperar(1)]).map((i) => i.message)).toContain(PROBLEMAS_DO_FLUXO.esperaSemNada);
    const dentro = recusa([se([tag("a"), esperar(1)], [])]);
    expect(dentro.find((i) => i.message === PROBLEMAS_DO_FLUXO.esperaSemNada)?.path).toEqual(["actions", 0, "config", "sim", 1]);
  });

  it("passo depois da ramificação é a junção dos dois caminhos e é aceito", () => {
    expect(createAutomationRuleSchema.safeParse(regra([se([tag("a")], [tag("b")]), tag("depois")])).success).toBe(true);
  });

  it("espera no fim de um caminho vale quando há junção depois do 'se'", () => {
    expect(createAutomationRuleSchema.safeParse(regra([se([tag("a"), esperar(1)], []), tag("depois")])).success).toBe(true);
    // ⛔ CONTROLE: sem a junção, a mesma espera não faz nada e é recusada.
    expect(recusa([se([tag("a"), esperar(1)], [])]).map((i) => i.message)).toContain(PROBLEMAS_DO_FLUXO.esperaSemNada);
  });

  it("ramificação com os dois caminhos vazios é recusada", () => {
    expect(recusa([se([], [])]).map((i) => i.message)).toContain(PROBLEMAS_DO_FLUXO.seVazio);
  });

  it("espera acima de 30 dias é recusada", () => {
    expect(recusa([esperar(31), tag("a")]).map((i) => i.path)).toContainEqual(["actions", 0, "config", "quantidade"]);
  });

  it("a trava de laço desce nos caminhos: mover o lead no 'não' de um gatilho de responsável é recusado", () => {
    const mover = { type: "create_or_move_lead", config: { pipeline_id: FUNIL, stage_id: ETAPA } };
    expect(recusa([se([tag("a")], [mover])], "lead.assigned").map((i) => i.message)).toEqual([MENSAGEM_DO_LACO_DE_LEAD]);
  });

  it("um rodízio no sim e outro no não contam como dois", () => {
    const rodizio = { type: "assign_owner", config: { modo: "rodizio", fila: [{ user_id: U(4), pausado: false }] } };
    expect(createAutomationRuleSchema.safeParse(regra([se([rodizio], [tag("a")])])).success).toBe(true);
    const issues = recusa([se([rodizio], [rodizio])]);
    expect(issues.map((i) => i.message)).toEqual([MENSAGEM_DO_RODIZIO_FORA_DO_LUGAR]);
    expect(issues[0]!.path).toEqual(["actions", 0, "config", "nao", 0, "config", "modo"]);
  });
});

describe("o que lia a lista plana agora desce nos caminhos", () => {
  it("o segredo de um webhook dentro do 'sim' sai cifrado", async () => {
    const admin = { rpc: async () => ({ data: "\\xc1f7a00", error: null }) } as unknown as SupabaseClient;
    const webhook = { type: "call_webhook", config: { url: "https://erp.test/hook", secret: "nao-pode-ficar-aberto" } };
    const out = await encryptRuleActionSecrets(admin, [se([webhook], [])]);
    expect(JSON.stringify(out)).not.toContain("nao-pode-ficar-aberto");
    expect(((out![0]!.config!.sim as AcaoCrua[])[0]!.config as Record<string, unknown>).secret_enc).toBe("c1f7a00");
  });

  it("o funil citado dentro de um caminho barra o arquivamento", () => {
    const mover = { type: "create_or_move_lead", config: { pipeline_id: FUNIL, stage_id: ETAPA } };
    expect(regrasQueApontamPara([{ name: "R", is_active: true, actions: [se([], [mover])] }], FUNIL)).toEqual(["R"]);
  });
});

describe("desenho com ramificação", () => {
  const gravada: RegraGravada = {
    trigger_event: "lead.created",
    trigger_config: {},
    conditions: [],
    actions: LEMBRETE as RegraGravada["actions"],
  };

  it("abrir e salvar sem mexer devolve a mesma árvore", () => {
    const r = validarDesenho({ nome: "Lembrete", desenho: desenhoDaRegra(gravada), regraGravada: gravada });
    expect(r.problemas).toEqual([]);
    expect(r.ok && r.corpo.actions).toEqual(LEMBRETE);
  });

  it("os caminhos ficam nas ligações, com a saída marcada, e não nos dados da caixa", () => {
    const d = desenhoDaRegra(gravada);
    const caixaDoSe = d.caixas.find((c) => c.data.kind === "acao" && c.data.acao.type === "se")!;
    expect(caixaDoSe.data.kind === "acao" && caixaDoSe.data.acao.config.sim).toBeUndefined();
    expect(d.ligacoes.filter((l) => l.source === caixaDoSe.id).map((l) => l.saida).sort()).toEqual(["nao", "sim"]);
  });

  it("o erro de um passo dentro do 'não' aparece na caixa dele", () => {
    const quebrada: RegraGravada = { ...gravada, actions: [se([tag("a")], [msg("")])] as RegraGravada["actions"] };
    const d = desenhoDaRegra(quebrada);
    const r = validarDesenho({ nome: "X", desenho: d, regraGravada: quebrada });
    expect(r.ok).toBe(false);
    const caixaDaMensagem = percorrer(d).porCaminho.get("0.nao.0")!;
    expect(r.problemas.some((p) => p.caixa === caixaDaMensagem.id)).toBe(true);
  });

  it("um 'se' sem nada ligado nas saídas é apontado na caixa", () => {
    const d = desenhoDaRegra({ ...gravada, actions: [tag("a")] as RegraGravada["actions"] });
    const comSe = inserirDepois(d, null, {
      id: "acao-9",
      type: "acao",
      position: { x: 0, y: 0 },
      data: { kind: "acao", acao: { type: "se", config: { combinar: "todas", condicoes: [] } } },
    });
    expect(percorrer(comSe).problemas).toContainEqual({ caixa: "acao-9", mensagem: PROBLEMAS.seSemCaminho });
  });

  it("caixa nova depois de um 'se' entra na primeira saída livre", () => {
    const d = desenhoDaRegra({ ...gravada, actions: [se([tag("a")], [])] as RegraGravada["actions"] });
    const seId = percorrer(d).porCaminho.get("0")!.id;
    const novo = inserirDepois(d, seId, {
      id: "acao-9",
      type: "acao",
      position: { x: 0, y: 0 },
      data: { kind: "acao", acao: tag("b") },
    });
    expect(novo.ligacoes).toContainEqual(expect.objectContaining({ source: seId, target: "acao-9", saida: "nao" }));
  });

  it("a junção: abrir e salvar devolve o passo depois do 'se', ligado na saída comum dele", () => {
    const comJuncao: RegraGravada = {
      ...gravada,
      actions: [se([tag("a"), tag("a2")], [tag("b")]), tag("depois")] as RegraGravada["actions"],
    };
    const d = desenhoDaRegra(comJuncao);
    const p = percorrer(d);
    const seId = p.porCaminho.get("0")!.id;
    const depois = p.porCaminho.get("1")!;
    expect(d.ligacoes).toContainEqual(expect.objectContaining({ source: seId, target: depois.id }));
    expect(d.ligacoes.find((l) => l.target === depois.id)?.saida).toBeUndefined();
    const r = validarDesenho({ nome: "J", desenho: d, regraGravada: comJuncao });
    expect(r.problemas).toEqual([]);
    expect(r.ok && r.corpo.actions).toEqual(comJuncao.actions);
  });

  it("ligar pela alça 'depois' do 'se' cria a junção; sem alça nenhuma é recusado", () => {
    const d = desenhoDaRegra({ ...gravada, actions: [se([tag("a")], [tag("b")])] as RegraGravada["actions"] });
    const nova = { id: "acao-9", type: "acao" as const, position: { x: 0, y: 0 }, data: { kind: "acao" as const, acao: tag("c") } };
    const comCaixa = { ...d, caixas: [...d.caixas, nova] };
    const seId = percorrer(d).porCaminho.get("0")!.id;
    expect(ligar(comCaixa, seId, "acao-9", null)).toEqual({ ok: false, recusa: RECUSAS_DE_LIGACAO.seSemSaida });
    const r = ligar(comCaixa, seId, "acao-9", SAIDA_DEPOIS);
    expect(r.ok).toBe(true);
    if (r.ok) expect(percorrer(r.desenho).porCaminho.get("1")?.id).toBe("acao-9");
  });

  it("caixa nova depois de um 'se' com as duas saídas ocupadas entra na junção", () => {
    const d = desenhoDaRegra({ ...gravada, actions: [se([tag("a")], [tag("b")])] as RegraGravada["actions"] });
    const seId = percorrer(d).porCaminho.get("0")!.id;
    const novo = inserirDepois(d, seId, { id: "acao-9", type: "acao", position: { x: 0, y: 0 }, data: { kind: "acao", acao: tag("c") } });
    expect(percorrer(novo).porCaminho.get("1")?.id).toBe("acao-9");
  });

  it("organizar põe a junção abaixo do caminho mais comprido", () => {
    const d = organizar(
      desenhoDaRegra({ ...gravada, actions: [se([tag("a"), tag("a2"), tag("a3")], [tag("b")]), tag("depois")] as RegraGravada["actions"] }),
    );
    const p = percorrer(d);
    const pos = (chave: string) => d.caixas.find((c) => c.id === p.porCaminho.get(chave)!.id)!.position;
    expect(pos("1").y).toBeGreaterThan(pos("0.sim.2").y);
    expect(pos("1").x).toBe(pos("0").x);
  });

  it("organizar põe o sim à esquerda e o não à direita", () => {
    const d = organizar(desenhoDaRegra(gravada));
    const p = percorrer(d);
    const x = (chave: string) => d.caixas.find((c) => c.id === p.porCaminho.get(chave)!.id)!.position.x;
    expect(x("2.sim.0")).toBeLessThan(x("2.nao.0"));
  });
});

describe("o percurso do motor", () => {
  beforeEach(() => executados.splice(0));

  const evento: EventRow = {
    id: "ev-1",
    organization_id: "org-1",
    event_type: "lead.created",
    entity_kind: "crm_lead",
    entity_id: null,
    payload: {},
    metadata: {},
    consumed_by: [],
    attempts: 0,
  };

  /** Responde à pergunta "o cliente respondeu?" com a lista de mensagens dada. */
  const adminComMensagens = (mensagens: number): SupabaseClient => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gt"]) q[m] = () => q;
    q.limit = async () => ({ data: Array.from({ length: mensagens }, (_, i) => ({ id: i })), error: null });
    return { from: () => q } as unknown as SupabaseClient;
  };

  const execucao = (acoes: AcaoCrua[], mensagens: number) => ({
    admin: adminComMensagens(mensagens),
    serviceBoundaries: new Map(),
    row: evento,
    rule: { id: "r1", name: "Lembrete" },
    acoes,
    context: { contact: { id: "c1" } } as Record<string, unknown>,
    inicio: "2026-10-30T12:00:00.000Z",
    agora: () => new Date("2026-10-30T12:00:00.000Z"),
  });

  it("para na espera, com o caminho do passo seguinte e a hora de voltar", async () => {
    const results: ActionResultDetail[] = [];
    const desfecho = await executarFluxo(execucao(LEMBRETE, 0), [0], results);
    expect(executados.map((e) => e.tipo)).toEqual(["send_whatsapp_message"]);
    expect(desfecho).toEqual({ tipo: "espera", caminho: [2], ate: "2026-10-31T12:00:00.000Z" });
    expect(results.at(-1)).toMatchObject({ type: "esperar", status: "postponed", detail: { caminho: "1" } });
    expect(statusDaExecucao(results, desfecho)).toBe("aguardando");
  });

  it("retomada: sem resposta do cliente, segue pelo 'não' inteiro", async () => {
    const results: ActionResultDetail[] = [];
    const desfecho = await executarFluxo(execucao(LEMBRETE, 0), [2], results);
    expect(desfecho).toEqual({ tipo: "fim" });
    expect(executados.map((e) => e.config)).toEqual([
      { channel_session_id: CANAL, template: "Viu minha mensagem?" },
      { tags: ["sem-resposta"] },
    ]);
    expect(results[0]).toMatchObject({ type: "se", detail: { caminho: "2", saida: "nao" } });
    expect(results.slice(1).map((r) => r.detail?.caminho)).toEqual(["2.nao.0", "2.nao.1"]);
  });

  it("retomada: com resposta do cliente, segue pelo 'sim'", async () => {
    const results: ActionResultDetail[] = [];
    await executarFluxo(execucao(LEMBRETE, 1), [2], results);
    expect(executados.map((e) => e.config)).toEqual([{ tags: ["respondeu"] }]);
    expect(results[0]).toMatchObject({ type: "se", detail: { saida: "sim" } });
  });

  it("a junção roda depois do caminho escolhido, qualquer que seja", async () => {
    const acoes = [se([tag("respondeu")], [tag("sem-resposta")]), tag("depois")];
    for (const [mensagens, esperado] of [[1, "respondeu"], [0, "sem-resposta"]] as const) {
      executados.splice(0);
      const results: ActionResultDetail[] = [];
      expect(await executarFluxo(execucao(acoes, mensagens), [0], results)).toEqual({ tipo: "fim" });
      expect(executados.map((e) => e.config)).toEqual([{ tags: [esperado] }, { tags: ["depois"] }]);
      expect(results.at(-1)?.detail?.caminho).toBe("1");
    }
  });

  it("caminho escolhido vazio vai direto para a junção", async () => {
    const results: ActionResultDetail[] = [];
    await executarFluxo(execucao([se([tag("respondeu")], []), tag("depois")], 0), [0], results);
    expect(executados.map((e) => e.config)).toEqual([{ tags: ["depois"] }]);
  });

  it("espera dentro de um caminho: a retomada termina o caminho e sobe para a junção", async () => {
    const acoes = [se([], [tag("antes"), esperar(1), tag("depois-da-espera")]), tag("juncao")];
    const results: ActionResultDetail[] = [];
    const parou = await executarFluxo(execucao(acoes, 0), [0], results);
    expect(parou).toEqual({ tipo: "espera", caminho: [0, "nao", 2], ate: "2026-10-31T12:00:00.000Z" });
    executados.splice(0);
    const fim = await executarFluxo(execucao(acoes, 0), [0, "nao", 2], []);
    expect(fim).toEqual({ tipo: "fim" });
    expect(executados.map((e) => e.config)).toEqual([{ tags: ["depois-da-espera"] }, { tags: ["juncao"] }]);
  });

  it("espera no fim de um caminho: a retomada vai direto para a junção", async () => {
    const acoes = [se([], [tag("antes"), esperar(1)]), tag("juncao")];
    const parou = await executarFluxo(execucao(acoes, 0), [0], []);
    expect(parou).toMatchObject({ tipo: "espera", caminho: [0, "nao", 2] });
    executados.splice(0);
    await executarFluxo(execucao(acoes, 0), [0, "nao", 2], []);
    expect(executados.map((e) => e.config)).toEqual([{ tags: ["juncao"] }]);
  });

  it("a pré-checagem inclui a junção só quando algum caminho chega nela sem esperar", () => {
    expect(acoesQueRodamAgora([se([tag("a")], [esperar(1), tag("b")]), tag("j")], [0]).map((a) => a.config)).toEqual([
      { tags: ["a"] },
      { tags: ["j"] },
    ]);
    expect(acoesQueRodamAgora([se([esperar(1), tag("a")], [esperar(1), tag("b")]), tag("j")], [0])).toEqual([]);
    // De dentro de um caminho, sobe para a junção.
    expect(acoesQueRodamAgora([se([], [tag("x")]), tag("j")], [0, "nao", 0]).map((a) => a.config)).toEqual([
      { tags: ["x"] },
      { tags: ["j"] },
    ]);
  });

  it("a pré-checagem de envio só olha o que roda agora, nos dois lados do 'se'", () => {
    expect(acoesQueRodamAgora(LEMBRETE, [0]).map((a) => a.config)).toEqual([msg("Oi!").config]);
    expect(acoesQueRodamAgora(LEMBRETE, [2]).map((a) => a.type)).toEqual(["add_tag", "send_whatsapp_message", "add_tag"]);
  });

  it("execução com falha antes da espera fica parcial, não 'esperando'", () => {
    const results: ActionResultDetail[] = [
      { type: "add_tag", status: "failed", error: "no_tags" },
      { type: "esperar", status: "postponed" },
    ];
    expect(statusDaExecucao(results, { tipo: "espera", caminho: [2], ate: "x" })).toBe("partial");
  });
});

/* ───────────── a rodada das esperas, sobre um banco em memória ───────────── */

type Linha = Record<string, unknown>;

/** O mínimo do supabase-js que a rodada usa, sobre tabelas em memória. */
function bancoEmMemoria(tabelas: Record<string, Linha[]>): SupabaseClient {
  class Consulta {
    private filtros: Array<(l: Linha) => boolean> = [];
    private mudanca: Linha | null = null;
    private limite = Infinity;
    constructor(private tabela: string) {}
    select() { return this; }
    update(m: Linha) { this.mudanca = m; return this; }
    eq(c: string, v: unknown) { this.filtros.push((l) => l[c] === v); return this; }
    in(c: string, vs: unknown[]) { this.filtros.push((l) => vs.includes(l[c])); return this; }
    neq(c: string, v: unknown) { this.filtros.push((l) => l[c] !== v); return this; }
    lte(c: string, v: string) { this.filtros.push((l) => String(l[c]) <= v); return this; }
    gt(c: string, v: string) { this.filtros.push((l) => String(l[c]) > v); return this; }
    or(expr: string) {
      // Só a forma que a rodada usa: pendente, ou retomando há mais que o limite.
      const desde = /retomando_em\.lt\.([^)]+)\)/.exec(expr)?.[1] ?? "";
      this.filtros.push((l) => l.status === "pendente" || (l.status === "retomando" && String(l.retomando_em) < desde));
      return this;
    }
    order() { return this; }
    limit(n: number) { this.limite = n; return this; }
    private rodar(): Linha[] {
      const linhas = (tabelas[this.tabela] ?? []).filter((l) => this.filtros.every((f) => f(l))).slice(0, this.limite);
      if (this.mudanca) for (const l of linhas) Object.assign(l, this.mudanca);
      return linhas;
    }
    async maybeSingle() { return { data: this.rodar()[0] ?? null, error: null }; }
    then<A, B>(ok?: ((v: { data: unknown; error: null }) => A) | null, erro?: ((e: unknown) => B) | null) {
      return Promise.resolve({ data: this.rodar(), error: null }).then(ok, erro);
    }
  }
  // O lote da rodada (`fn_lote_justo_de_esperas`): pendente vencida, ou
  // retomando há mais que o limite. A vez por empresa é medida no banco real
  // (`tests/invariants/lote5-recursos.test.ts`); aqui há uma empresa só.
  const rpc = async (_fn: string, a: { p_agora: string; p_presa_desde: string; p_limite: number }) => ({
    data: (tabelas.automation_rule_waits ?? [])
      .filter(
        (l) =>
          String(l.retomar_em) <= a.p_agora &&
          (l.status === "pendente" || (l.status === "retomando" && String(l.retomando_em) < a.p_presa_desde)),
      )
      .slice(0, a.p_limite)
      .map((l) => ({ id: l.id })),
    error: null,
  });
  return { from: (t: string) => new Consulta(t), rpc } as unknown as SupabaseClient;
}

describe("a rodada das esperas", () => {
  beforeEach(() => executados.splice(0));

  const AGORA = new Date("2026-10-31T12:00:00.000Z");
  const montar = (regraAtiva: boolean, espera: Partial<Linha> = {}, statusDaEmpresa = "active") => {
    const tabelas: Record<string, Linha[]> = {
      organizations: [{ id: "org-1", status: statusDaEmpresa }],
      automation_rules: [{ id: "r1", organization_id: "org-1", name: "Lembrete", is_active: regraAtiva }],
      contacts: [{ id: "c1", organization_id: "org-1", is_personal: false }],
      messages: [],
      automation_rule_runs: [
        {
          id: "run-1",
          organization_id: "org-1",
          status: "aguardando",
          actions_result: [
            { type: "send_whatsapp_message", status: "success", detail: { caminho: "0" } },
            { type: "esperar", status: "postponed", detail: { caminho: "1" } },
          ],
        },
      ],
      automation_rule_waits: [
        {
          id: "w1",
          organization_id: "org-1",
          rule_id: "r1",
          run_id: "run-1",
          contact_id: "c1",
          evento: {
            id: "ev-1",
            organization_id: "org-1",
            event_type: "contact.tag_added",
            entity_kind: "contact",
            entity_id: "c1",
            payload: {},
            metadata: {},
            created_at: "2026-10-30T12:00:00.000Z",
          },
          acoes: LEMBRETE,
          caminho: "2",
          retomar_em: "2026-10-31T11:59:00.000Z",
          status: "pendente",
          retomando_em: null,
          ...espera,
        },
      ],
    };
    return { tabelas, admin: bancoEmMemoria(tabelas) };
  };

  it("retoma do caminho gravado, segue pelo 'não' e fecha a linha da Atividade", async () => {
    const { rodarEsperas } = await import("./esperas");
    const { tabelas, admin } = montar(true);
    const r = await rodarEsperas(admin, { agora: AGORA });
    expect(r).toEqual({ retomadas: 1, canceladas: 0, reagendadas: 0, erros: [] });
    expect(executados.map((e) => e.config)).toEqual([
      { channel_session_id: CANAL, template: "Viu minha mensagem?" },
      { tags: ["sem-resposta"] },
    ]);
    const run = tabelas.automation_rule_runs![0]!;
    expect(run.status).toBe("success");
    const results = run.actions_result as ActionResultDetail[];
    expect(results[1]).toMatchObject({ type: "esperar", status: "success" });
    expect(results.map((x) => x.type)).toEqual(["send_whatsapp_message", "esperar", "se", "send_whatsapp_message", "add_tag"]);
    expect(tabelas.automation_rule_waits![0]!.status).toBe("concluida");
  });

  it("contato anonimizado durante a espera: nada roda, mesmo com o payload zerado", async () => {
    const { rodarEsperas } = await import("./esperas");
    const { tabelas, admin } = montar(true);
    tabelas.contacts![0]!.is_anonymized = true;
    const r = await rodarEsperas(admin, { agora: AGORA });
    expect(r.canceladas).toBe(1);
    expect(executados).toEqual([]);
    expect(tabelas.automation_rule_waits![0]).toMatchObject({ status: "cancelada", motivo: "contato_anonimizado" });
    const results = tabelas.automation_rule_runs![0]!.actions_result as ActionResultDetail[];
    expect(results[1]).toMatchObject({ type: "esperar", status: "skipped", error: "contato_anonimizado" });
  });

  it("regra desligada durante a espera: nada roda e a Atividade diz por quê", async () => {
    const { rodarEsperas } = await import("./esperas");
    const { tabelas, admin } = montar(false);
    const r = await rodarEsperas(admin, { agora: AGORA });
    expect(r.canceladas).toBe(1);
    expect(executados).toEqual([]);
    expect(tabelas.automation_rule_waits![0]).toMatchObject({ status: "cancelada", motivo: "regra_desligada" });
    const results = tabelas.automation_rule_runs![0]!.actions_result as ActionResultDetail[];
    expect(results[1]).toMatchObject({ type: "esperar", status: "skipped", error: "regra_desligada" });
    expect(tabelas.automation_rule_runs![0]!.status).toBe("partial");
  });

  it("retomada que caiu no meio não roda de novo (mandaria repetido)", async () => {
    const { rodarEsperas } = await import("./esperas");
    const { tabelas, admin } = montar(true, { status: "retomando", retomando_em: "2026-10-31T11:00:00.000Z" });
    await rodarEsperas(admin, { agora: AGORA });
    expect(executados).toEqual([]);
    expect(tabelas.automation_rule_waits![0]).toMatchObject({ status: "cancelada", motivo: "execucao_interrompida" });
  });

  it("empresa parada: nada roda quando a espera vence", async () => {
    const { rodarEsperas } = await import("./esperas");
    const { tabelas, admin } = montar(true, {}, "suspended");
    await rodarEsperas(admin, { agora: AGORA });
    expect(executados).toEqual([]);
    expect(tabelas.automation_rule_waits![0]).toMatchObject({ status: "cancelada", motivo: "empresa_parada" });
  });

  it("espera que ainda não venceu fica quieta", async () => {
    const { rodarEsperas } = await import("./esperas");
    const { tabelas, admin } = montar(true, { retomar_em: "2026-10-31T12:30:00.000Z" });
    const r = await rodarEsperas(admin, { agora: AGORA });
    expect(r).toEqual({ retomadas: 0, canceladas: 0, reagendadas: 0, erros: [] });
    expect(tabelas.automation_rule_waits![0]!.status).toBe("pendente");
  });
});
