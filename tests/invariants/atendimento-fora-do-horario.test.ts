import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { haQuemAtendaASessao } from "@/lib/ai/agents/quem-atende-a-sessao";
import { aplicarRespostaForaDoHorario, MARCA_DA_RESPOSTA } from "@/lib/atendimento/horario/handler";
import type { DepsDaResposta } from "@/lib/atendimento/resposta-automatica/deps";
import { idDaRespostaAutomatica } from "@/lib/atendimento/resposta-automatica/fatos";

import { routingPgSupabase } from "../support/routing-pg-supabase";

/**
 * A RESPOSTA DE FORA DO HORÁRIO contra o Postgres do baseline: as guardas leem
 * contato, conversa, canal e agente de verdade, e o "uma vez por período" é a PK
 * real de `messages`. Só o que sai para fora é dublê: a porta de envio grava a
 * mesma linha que o `sendMessageHandler` grava, e o ritmo do canal é controlado
 * pelo caso. A forma do `sendMessageHandler` com `naoCobreAEspera` é medida em
 * `tests/unit/resposta-automatica-nao-cobre-a-espera.test.ts`.
 */
const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 5,
});
const { client: admin } = routingPgSupabase(pool);

const ORG = "ca110939-0000-4000-8000-00000000000a";
const OUTRA_ORG = "ca110939-0000-4000-8000-00000000000b";
const SP = "America/Sao_Paulo";

// 2026-11-04 é quarta-feira: 01h30 está no período fechado de terça às 18h.
const MADRUGADA = new Date("2026-11-04T01:30:00-03:00");
const NOITE_SEGUINTE = new Date("2026-11-04T22:00:00-03:00");
const MEIO_DIA = new Date("2026-11-04T12:00:00-03:00");

const COMERCIAL = { inicio: "08:00", fim: "18:00" };
const CONFIG = {
  ativo: true,
  dias: [null, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, null],
  texto: "Voltamos às 8h.",
};

let canal: string;
let canalOutraOrg: string;

async function criarCanal(org: string, metadata: Record<string, unknown> = {}, telefone: string | null = null) {
  const id = randomUUID();
  await pool.query(
    `insert into channel_sessions(id,organization_id,waha_session_name,status,webhook_secret_encrypted,metadata,phone_number)
     values($1,$2,$3,'WORKING','\\x00'::bytea,$4,$5)`,
    [id, org, `horario-${id}`, JSON.stringify(metadata), telefone],
  );
  return id;
}

interface OpcoesDoContato {
  org?: string;
  canalId?: string;
  telefone?: string | null;
  bloqueado?: boolean;
  anonimizado?: boolean;
  pessoal?: boolean;
  forceHuman?: boolean;
  aiOptOut?: boolean;
  grupo?: boolean;
}

/** Um contato com uma conversa e uma mensagem recebida. Devolve os ids. */
async function cenario(sentAt: Date, body = "oi, boa noite", o: OpcoesDoContato = {}) {
  const org = o.org ?? ORG;
  const canalId = o.canalId ?? canal;
  const contato = randomUUID();
  const conversa = randomUUID();
  await pool.query(
    `insert into contacts(id,organization_id,display_name,phone_number,is_blocked,is_anonymized,anonymized_at,is_personal,force_human,ai_opt_out)
     values($1,$2,'Cliente',$3,$4,$5,$6,$7,$8,$9)`,
    [contato, org, o.telefone ?? null, o.bloqueado ?? false, o.anonimizado ?? false, o.anonimizado ? new Date().toISOString() : null, o.pessoal ?? false, o.forceHuman ?? false, o.aiOptOut ?? false],
  );
  await pool.query(
    `insert into conversations(id,organization_id,contact_id,channel_session_id,status,is_group,group_chat_id)
     values($1,$2,$3,$4,'open',$5,$6)`,
    [conversa, org, contato, canalId, o.grupo ?? false, o.grupo ? `${conversa}@g.us` : null],
  );
  const mensagem = await novaEntrada(org, conversa, contato, canalId, sentAt, body);
  return { org, contato, conversa, canalId, mensagem };
}

async function novaEntrada(org: string, conversa: string, contato: string, canalId: string, sentAt: Date, body: string) {
  const id = randomUUID();
  await pool.query(
    `insert into messages(id,organization_id,conversation_id,channel_session_id,contact_id,type,direction,status,body,sent_via,sent_at)
     values($1,$2,$3,$4,$5,'text','inbound','delivered',$6,'external_device',$7)`,
    [id, org, conversa, canalId, contato, body, sentAt.toISOString()],
  );
  return id;
}

async function ligar(org = ORG, config: unknown = CONFIG) {
  await pool.query("update organizations set settings = settings || $2::jsonb where id=$1", [
    org,
    JSON.stringify({ horario_atendimento: config }),
  ]);
}

const envios: Array<{ org: string; conversa: string; chave: string; corpo: string }> = [];
let ritmo: Awaited<ReturnType<DepsDaResposta["pacing"]["decide"]>> = { liberado: true };
let contados = 0;
let motivoDaRetencao: string | null = null;

function deps(agora: Date, origem: "worker" | "request" = "worker"): DepsDaResposta {
  return {
    admin,
    agora: () => agora,
    origemDoDreno: () => origem,
    haAgenteNoNumero: async (org, s) =>
      (await haQuemAtendaASessao(pool, org, s, { ignorarPausados: true })) !== false,
    pacing: {
      decide: async () => ritmo,
      registraEnvio: async () => {
        contados += 1;
      },
    },
    // A mesma linha do `sendMessageHandler`: a PK derivada da chave.
    envia: async (_admin, e) => {
      const id = idDaRespostaAutomatica(e.chave);
      const c = await pool.query(
        "select contact_id,channel_session_id from conversations where organization_id=$1 and id=$2",
        [e.organizationId, e.conversationId],
      );
      const r = await pool.query(
        `insert into messages(id,organization_id,conversation_id,channel_session_id,contact_id,type,direction,status,body,sent_via,metadata)
         values($1,$2,$3,$4,$5,'text','outbound','${motivoDaRetencao ? "queued" : "sent"}',$6,'automation',$7) on conflict(id) do nothing returning id`,
        [id, e.organizationId, e.conversationId, c.rows[0].channel_session_id, c.rows[0].contact_id, e.corpo, JSON.stringify({ idempotency_key: e.chave, ...e.marca })],
      );
      if (r.rowCount) envios.push({ org: e.organizationId, conversa: e.conversationId, chave: e.chave, corpo: e.corpo });
      return motivoDaRetencao
        ? { id, status: "queued", metadata: { queued_reason: motivoDaRetencao } }
        : { id, status: "sent" };
    },
  };
}

const evento = (org: string, mensagem: string) => ({ organization_id: org, payload: { message_id: mensagem } });

beforeAll(async () => {
  for (const [id, nome] of [[ORG, "a"], [OUTRA_ORG, "b"]] as const) {
    await pool.query(
      "insert into organizations(id,slug,legal_name,display_name,timezone) values($1,$2,$3,$3,$4) on conflict(id) do nothing",
      [id, `horario-${nome}-0939`, `Horario ${nome}`, SP],
    );
  }
  canal = await criarCanal(ORG);
  canalOutraOrg = await criarCanal(OUTRA_ORG);
});
afterAll(() => pool.end());
beforeEach(async () => {
  envios.length = 0;
  ritmo = { liberado: true };
  contados = 0;
  await pool.query("update organizations set settings='{}' where id=any($1)", [[ORG, OUTRA_ORG]]);
});

describe("quando responde", () => {
  // Sem `detail`: o dreno gravaria o motivo em `last_error`, em toda mensagem de toda empresa.
  it("desligada por padrão: a organização que não ligou não nota nada", async () => {
    const c = await cenario(MADRUGADA);
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toEqual({ status: "skipped" });
    expect(envios).toEqual([]);
  });

  it("ligada, responde quem escreveu de madrugada, marcado na mensagem e contado no ritmo", async () => {
    await ligar();
    const c = await cenario(MADRUGADA);
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({ status: "ok" });
    expect(envios).toHaveLength(1);
    expect(envios[0]!.corpo).toBe("Voltamos às 8h.");
    const linha = await pool.query(
      "select sent_via,metadata from messages where organization_id=$1 and conversation_id=$2 and direction='outbound'",
      [ORG, c.conversa],
    );
    expect(linha.rows[0].sent_via).toBe("automation");
    expect(linha.rows[0].metadata[MARCA_DA_RESPOSTA]).toBe(true);
    expect(contados).toBe(1);
  });

  it("canal fora do ar: a resposta retida é retirada, e o vigia não a entrega depois", async () => {
    await ligar();
    const c = await cenario(MADRUGADA);
    motivoDaRetencao = "channel_session_not_working";
    try {
      const desfecho = await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem));
      expect(desfecho).toMatchObject({ status: "skipped", detail: "canal_fora_do_ar" });
    } finally {
      motivoDaRetencao = null;
    }
    const linha = await pool.query(
      "select status,error_code from messages where organization_id=$1 and conversation_id=$2 and direction='outbound'",
      [ORG, c.conversa],
    );
    expect(linha.rows[0]).toMatchObject({ status: "failed", error_code: "resposta_fora_do_horario_retirada" });
    expect(contados).toBe(0);
  });

  it("dentro do horário não responde", async () => {
    await ligar();
    const c = await cenario(MEIO_DIA);
    expect(await aplicarRespostaForaDoHorario(deps(MEIO_DIA), evento(ORG, c.mensagem))).toMatchObject({
      status: "skipped",
      detail: "dentro_do_horario",
    });
    expect(envios).toEqual([]);
  });

  it("uma vez por período, por contato; o período seguinte responde de novo", async () => {
    await ligar();
    const c = await cenario(MADRUGADA);
    await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem));

    const segunda = await novaEntrada(ORG, c.conversa, c.contato, c.canalId, MADRUGADA, "alguém aí?");
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, segunda))).toMatchObject({
      status: "skipped",
      detail: "ja_respondido_no_periodo",
    });
    expect(envios).toHaveLength(1);

    const outroPeriodo = await novaEntrada(ORG, c.conversa, c.contato, c.canalId, NOITE_SEGUINTE, "voltei");
    expect(await aplicarRespostaForaDoHorario(deps(NOITE_SEGUINTE), evento(ORG, outroPeriodo))).toMatchObject({ status: "ok" });
    expect(envios).toHaveLength(2);
  });

  it("duas mensagens ao mesmo tempo geram uma resposta só", async () => {
    await ligar();
    const c = await cenario(MADRUGADA);
    const segunda = await novaEntrada(ORG, c.conversa, c.contato, c.canalId, MADRUGADA, "oi de novo");
    await Promise.all([
      aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem)),
      aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, segunda)),
    ]);
    expect(envios).toHaveLength(1);
  });

  it("a mensagem da noite que só é drenada com a empresa aberta não recebe 'estamos fechados'", async () => {
    await ligar();
    const c = await cenario(MADRUGADA);
    expect(await aplicarRespostaForaDoHorario(deps(MEIO_DIA), evento(ORG, c.mensagem))).toMatchObject({
      status: "skipped",
      detail: "dentro_do_horario",
    });
    const velha = await cenario(MADRUGADA);
    expect(await aplicarRespostaForaDoHorario(deps(NOITE_SEGUINTE), evento(ORG, velha.mensagem))).toMatchObject({
      status: "skipped",
      detail: "periodo_encerrou",
    });
    expect(envios).toEqual([]);
  });
});

describe("a IA continua com o aviso dela: nunca os dois", () => {
  async function agenteNoCanal(canalId: string, nome: string, pausado = false) {
    const agente = randomUUID();
    const versao = randomUUID();
    await pool.query(
      `insert into ai_agents(id,organization_id,name,system_prompt,kind,paused_at) values($1,$2,$3,'x','mcp_agent',$4)`,
      [agente, ORG, nome, pausado ? new Date().toISOString() : null],
    );
    await pool.query(
      `insert into ai_agent_versions(id,organization_id,agent_id,version_number,system_prompt,provider,model,channel_session_id,status,published_at)
       values($1,$2,$3,1,'x','anthropic','claude-sonnet-4-6',$4,'published',now())`,
      [versao, ORG, agente, canalId],
    );
    await pool.query("update ai_agents set published_version_id=$1 where id=$2", [versao, agente]);
  }

  it("versão publicada no número: não responde", async () => {
    await ligar();
    const comAgente = await criarCanal(ORG);
    await agenteNoCanal(comAgente, `Agente ${comAgente}`);
    const c = await cenario(MADRUGADA, "oi", { canalId: comAgente });
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({
      status: "skipped",
      detail: "ia_atende",
    });
    expect(envios).toEqual([]);
  });

  it("agente publicado em OUTRO número não conta", async () => {
    await ligar();
    const comAgente = await criarCanal(ORG);
    await agenteNoCanal(comAgente, `Agente ${comAgente}`);
    const c = await cenario(MADRUGADA);
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({ status: "ok" });
  });

  it("agente pausado não fala, então a resposta sai", async () => {
    await ligar();
    const pausado = await criarCanal(ORG);
    await agenteNoCanal(pausado, `Agente ${pausado}`, true);
    const c = await cenario(MADRUGADA, "oi", { canalId: pausado });
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({ status: "ok" });
  });

  it("force_human com agente publicado: é atendimento humano, responde", async () => {
    await ligar();
    const comAgente = await criarCanal(ORG);
    await agenteNoCanal(comAgente, `Agente ${comAgente}`);
    const c = await cenario(MADRUGADA, "oi", { canalId: comAgente, forceHuman: true });
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({ status: "ok" });
  });

  it("agente externo da organização também é IA: não responde", async () => {
    await ligar();
    await pool.query("update organizations set settings = settings || '{\"ai_dispatch_mode\":\"external\"}' where id=$1", [ORG]);
    const c = await cenario(MADRUGADA);
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({
      status: "skipped",
      detail: "ia_atende",
    });
  });
});

describe("quem não recebe", () => {
  const casos: Array<[string, string, OpcoesDoContato, string?]> = [
    ["grupo", "grupo", { grupo: true }],
    ["contato bloqueado", "contato_bloqueado", { bloqueado: true }],
    ["contato anonimizado", "contato_anonimizado", { anonimizado: true }],
    ["contato pessoal", "contato_pessoal", { pessoal: true }],
    ["quem pediu para sair NESTA mensagem, antes do bloqueio ser gravado", "pediu_para_sair", {}, "parar"],
  ];
  for (const [nome, motivo, opcoes, corpo] of casos) {
    it(nome, async () => {
      await ligar();
      const c = await cenario(MADRUGADA, corpo ?? "oi", opcoes);
      expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({
        status: "skipped",
        detail: motivo,
      });
      expect(envios).toEqual([]);
    });
  }

  it("número de uma conexão da própria organização", async () => {
    await ligar();
    await criarCanal(ORG, {}, "+5511977770939");
    const c = await cenario(MADRUGADA, "oi", { telefone: "+5511977770939" });
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({
      status: "skipped",
      detail: "numero_interno",
    });
    expect(envios).toEqual([]);
  });

  it("canal desligado pelo operador", async () => {
    await ligar();
    const desligado = await criarCanal(ORG, { disabled: true });
    const c = await cenario(MADRUGADA, "oi", { canalId: desligado });
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({
      status: "skipped",
      detail: "canal_fora_do_ar",
    });
  });

  it("canal em modo de teste: só o número de teste recebe, e sem linha falhada para os outros", async () => {
    await ligar();
    const emTeste = await criarCanal(ORG, { ai_gate: "allowlist", ai_gate_mode: "pre_go_live", ai_test_phone_numbers: ["+5511966660939"] });
    const fora = await cenario(MADRUGADA, "oi", { canalId: emTeste, telefone: "+5511955550939" });
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, fora.mensagem))).toMatchObject({
      status: "skipped",
      detail: "modo_de_teste",
    });
    expect(envios).toEqual([]);
    const testador = await cenario(MADRUGADA, "oi", { canalId: emTeste, telefone: "+5511966660939" });
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, testador.mensagem))).toMatchObject({ status: "ok" });
  });
});

describe("o ritmo do número e o dreno dentro do webhook", () => {
  it("vetado pelo ritmo volta na hora em que libera, sem mandar nem marcar", async () => {
    await ligar();
    const liberaEm = new Date(MADRUGADA.getTime() + 1500);
    ritmo = { liberado: false, motivo: "espacamento", liberaEm };
    const c = await cenario(MADRUGADA);
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({
      status: "retry",
      retry_at: liberaEm.toISOString(),
    });
    expect(envios).toEqual([]);
    ritmo = { liberado: true };
    expect(await aplicarRespostaForaDoHorario(deps(liberaEm), evento(ORG, c.mensagem))).toMatchObject({ status: "ok" });
    expect(envios).toHaveLength(1);
  });

  it("dentro do webhook se adia; a empresa que não ligou não sente nem o adiamento", async () => {
    const c = await cenario(MADRUGADA);
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA, "request"), evento(ORG, c.mensagem))).toEqual({ status: "skipped" });
    await ligar();
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA, "request"), evento(ORG, c.mensagem))).toMatchObject({
      status: "retry",
    });
    expect(envios).toEqual([]);
  });
});

describe("isolamento entre organizações", () => {
  it("a config de uma empresa não responde pela outra", async () => {
    await ligar(ORG);
    const c = await cenario(MADRUGADA, "oi", { org: OUTRA_ORG, canalId: canalOutraOrg });
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(OUTRA_ORG, c.mensagem))).toEqual({ status: "skipped" });
    expect(envios).toEqual([]);
  });

  it("evento de uma empresa não alcança mensagem de outra", async () => {
    await ligar(ORG);
    await ligar(OUTRA_ORG);
    const c = await cenario(MADRUGADA, "oi", { org: OUTRA_ORG, canalId: canalOutraOrg });
    expect(await aplicarRespostaForaDoHorario(deps(MADRUGADA), evento(ORG, c.mensagem))).toMatchObject({
      status: "skipped",
      detail: "mensagem_inexistente",
    });
    expect(envios).toEqual([]);
  });
});
