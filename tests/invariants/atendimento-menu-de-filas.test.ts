import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { haQuemAtendaASessao } from "@/lib/ai/agents/quem-atende-a-sessao";
import { aplicarMenuDeFilas } from "@/lib/atendimento/menu-filas/handler";
import { esperaDoMenu } from "@/lib/atendimento/menu-filas/rodizio";
import type { DepsDaResposta } from "@/lib/atendimento/resposta-automatica/deps";
import { idDaRespostaAutomatica } from "@/lib/atendimento/resposta-automatica/fatos";
import { esquecerMemoDosModulos } from "@/lib/instalacao/modulos";
import { runRoutingWorker } from "@/lib/routing/worker";
import { createAdminClient } from "@/lib/supabase/admin";

import { routingPgSupabase } from "../support/routing-pg-supabase";

/**
 * O MENU DE FILAS contra o Postgres do baseline, com o worker de rodízio REAL. O
 * que é dublê é só o que sai para fora: a porta de envio grava a mesma linha que o
 * `sendMessageHandler` grava, e o ritmo do canal é controlado pelo caso.
 *
 * Cada caso tem a sua organização, porque o worker lê a fila e o rodízio conta
 * atribuições por empresa.
 */
const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 5,
});
const query = (texto: string, args: unknown[] = []) => pool.query(texto, args);
const { client: admin } = routingPgSupabase(pool);

const ANA = "ca110a39-1111-4000-8000-000000000001";
const BRUNO = "ca110a39-1111-4000-8000-000000000002";
const CARLA = "ca110a39-1111-4000-8000-000000000003";
const USUARIOS = [ANA, BRUNO, CARLA];
const AGORA = new Date();

interface Empresa {
  org: string;
  canal: string;
  vendas: string;
  suporte: string;
}

const envios: Array<{ chave: string; corpo: string }> = [];
let ritmo: Awaited<ReturnType<DepsDaResposta["pacing"]["decide"]>> = { liberado: true };
let statusDoEnvio = "sent";
let motivoDaRetencao: string | null = null;

function deps(agora: Date = AGORA, origem: "worker" | "request" = "worker"): DepsDaResposta {
  return {
    admin,
    agora: () => agora,
    origemDoDreno: () => origem,
    haAgenteNoNumero: async (org, s) =>
      (await haQuemAtendaASessao(pool, org, s, { ignorarPausados: true })) !== false,
    pacing: { decide: async () => ritmo, registraEnvio: async () => {} },
    envia: async (_admin, e) => {
      const id = idDaRespostaAutomatica(e.chave);
      const metadata = { idempotency_key: e.chave, ...e.marca, ...(motivoDaRetencao ? { queued_reason: motivoDaRetencao } : {}) };
      const c = await query("select contact_id,channel_session_id from conversations where organization_id=$1 and id=$2", [e.organizationId, e.conversationId]);
      const r = await query(
        `insert into messages(id,organization_id,conversation_id,channel_session_id,contact_id,type,direction,status,body,sent_via,metadata,sent_at)
         values($1,$2,$3,$4,$5,'text','outbound',$6,$7,'automation',$8,$9) on conflict(id) do nothing returning id`,
        [id, e.organizationId, e.conversationId, c.rows[0].channel_session_id, c.rows[0].contact_id, statusDoEnvio, e.corpo, JSON.stringify(metadata), AGORA.toISOString()],
      );
      if (r.rowCount) envios.push({ chave: e.chave, corpo: e.corpo });
      return { id, status: statusDoEnvio, metadata };
    },
  };
}

async function criarEmpresa(modo = "round_robin"): Promise<Empresa> {
  const org = randomUUID();
  await query("insert into organizations(id,slug,legal_name,display_name) values($1,$2,'Menu','Menu')", [org, `menu-${org}`]);
  const canal = randomUUID();
  await query(
    `insert into channel_sessions(id,organization_id,waha_session_name,status,webhook_secret_encrypted) values($1,$2,$3,'WORKING','\\x00'::bytea)`,
    [canal, org, `menu-${canal}`],
  );
  for (const u of USUARIOS) {
    await query("insert into user_organizations(user_id,organization_id,role,accepted_at) values($1,$2,'agent',now())", [u, org]);
    await query("insert into attendant_availability(organization_id,user_id,is_available,capacity,schedule) values($1,$2,true,10,'{}')", [org, u]);
  }
  const vendas = (await query("insert into attendant_sectors(organization_id,name) values($1,'Vendas') returning id", [org])).rows[0].id as string;
  const suporte = (await query("insert into attendant_sectors(organization_id,name) values($1,'Suporte') returning id", [org])).rows[0].id as string;
  await query("insert into attendant_sector_members(organization_id,sector_id,user_id) values($1,$2,$3)", [org, vendas, ANA]);
  await query("insert into attendant_sector_members(organization_id,sector_id,user_id) values($1,$2,$3)", [org, suporte, BRUNO]);
  const settings = {
    routing: { mode: modo },
    menu_filas: {
      ativo: true,
      mensagem: "Com qual setor?",
      opcoes: [{ numero: 1, setor_id: vendas }, { numero: 2, setor_id: suporte }],
      mensagem_invalida: "Não entendi.",
    },
  };
  await query("update organizations set settings=$2 where id=$1", [org, JSON.stringify(settings)]);
  return { org, canal, vendas, suporte };
}

/** Uma conversa nova: o INSERT dispara o evento do rodízio, como na ingestão. */
async function novaConversa(e: Empresa, o: { forceHuman?: boolean; canal?: string } = {}) {
  const contato = randomUUID();
  const conversa = randomUUID();
  await query("insert into contacts(id,organization_id,display_name,force_human) values($1,$2,'Cliente',$3)", [contato, e.org, o.forceHuman ?? false]);
  await query("insert into conversations(id,organization_id,contact_id,channel_session_id,status) values($1,$2,$3,$4,'open')", [conversa, e.org, contato, o.canal ?? e.canal]);
  return { conversa, contato, canal: o.canal ?? e.canal };
}

let passo = 0;
async function entrada(e: Empresa, c: { conversa: string; contato: string; canal: string }, body: string, criadaEm?: Date) {
  const id = randomUUID();
  passo += 1;
  await query(
    `insert into messages(id,organization_id,conversation_id,channel_session_id,contact_id,type,direction,status,body,sent_via,sent_at,created_at)
     values($1,$2,$3,$4,$5,'text','inbound','delivered',$6,'external_device',$7,coalesce($8::timestamptz,now()))`,
    // Cada entrada um instante depois, para a ordem ser a do caso.
    [id, e.org, c.conversa, c.canal, c.contato, body, new Date(AGORA.getTime() + passo * 1000).toISOString(), criadaEm?.toISOString() ?? null],
  );
  return id;
}

const emSegundos = (s: number) => new Date(AGORA.getTime() + s * 1000);

/** Uma saída que não é do menu. `criadaEm` decide se veio antes ou depois dele. */
async function saida(e: Empresa, c: { conversa: string; contato: string; canal: string }, sentVia: string, criadaEm: Date, metadata: Record<string, unknown> = {}) {
  await query(
    `insert into messages(id,organization_id,conversation_id,channel_session_id,contact_id,type,direction,status,body,sent_via,sent_at,created_at,metadata)
     values($1,$2,$3,$4,$5,'text','outbound','sent','Oi, em que posso ajudar?',$6,$7,$7,$8)`,
    [randomUUID(), e.org, c.conversa, c.canal, c.contato, sentVia, criadaEm.toISOString(), JSON.stringify(metadata)],
  );
}

const menu = (e: Empresa, mensagem: string, agora: Date = AGORA) =>
  aplicarMenuDeFilas(deps(agora), { organization_id: e.org, payload: { message_id: mensagem } });

async function linhaDoMenu(e: Empresa, conversa: string) {
  const r = await query("select * from conversation_queue_menus where organization_id=$1 and conversation_id=$2 order by created_at desc limit 1", [e.org, conversa]);
  return r.rows[0] as { id: string; status: string; motivo: string | null; invalid_attempts: number; menu_sent_at: Date | null; deadline_at: Date; sector_id: string | null };
}
const conversaAgora = async (e: Empresa, conversa: string) =>
  (await query("select assigned_to_user_id,sector_id,status,service_revision from conversations where organization_id=$1 and id=$2", [e.org, conversa])).rows[0] as {
    assigned_to_user_id: string | null;
    sector_id: string | null;
    status: string;
    service_revision: number;
  };
const rodar = (e: Empresa, agora: Date = AGORA) => runRoutingWorker({ organizationId: e.org, now: agora });

/** Escolha e prazo pedem o rodízio "para agora" pelo relógio do BANCO: o tick do caso roda depois. */
const tickDepoisDaSaida = async (e: Empresa) => rodar(e, new Date(Date.now() + 1000));

async function agenteNoCanal(e: Empresa) {
  const agente = randomUUID();
  const versao = randomUUID();
  await query(`insert into ai_agents(id,organization_id,name,system_prompt,kind) values($1,$2,'Agente','x','mcp_agent')`, [agente, e.org]);
  await query(
    `insert into ai_agent_versions(id,organization_id,agent_id,version_number,system_prompt,provider,model,channel_session_id,status,published_at)
     values($1,$2,$3,1,'x','anthropic','claude-sonnet-4-6',$4,'published',now())`,
    [versao, e.org, agente, e.canal],
  );
  await query("update ai_agents set published_version_id=$1 where id=$2", [versao, agente]);
}

async function ligarModulo(ligado: boolean) {
  await query(
    `insert into platform_config(chave,valor) values('MODULO_SETORES',$1) on conflict(chave) do update set valor=excluded.valor`,
    [ligado ? "ligado" : "desligado"],
  );
  esquecerMemoDosModulos();
}

beforeAll(async () => {
  for (const u of USUARIOS) {
    await query("insert into auth.users(id,email) values($1,$2) on conflict(id) do nothing", [u, `menu-${u}@invariant.test`]);
  }
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  await ligarModulo(true);
});
afterAll(() => pool.end());
beforeEach(async () => {
  envios.length = 0;
  ritmo = { liberado: true };
  statusDoEnvio = "sent";
  motivoDaRetencao = null;
  await ligarModulo(true);
});

describe("schema: migration e apêndice do baseline", () => {
  const baseline = readFileSync(path.resolve(__dirname, "../../supabase/baseline.sql"), "utf8");
  const pasta = path.resolve(__dirname, "../../supabase/migrations");
  const arquivo = readdirSync(pasta).find((n) => n.includes("_9939_"))!;
  const migration = readFileSync(path.join(pasta, arquivo), "utf8");

  it("o apêndice é a migration, e o baseline reaplicado mantém o que já existe", async () => {
    const corpo = migration.split("\n").slice(2).join("\n");
    const marcoDaFk = "-- ---- menu de filas: setor da mesma empresa (migration 9939) ----";
    const [semFk, soFk] = corpo.split(marcoDaFk);
    // Cria função, então vem antes da VARREDURA anon; a FK depende de `attendant_sectors`, que vem depois.
    const varredura = baseline.indexOf("-- ---- VARREDURA anon:");
    expect(baseline.indexOf(semFk!.trim())).toBeGreaterThan(-1);
    expect(baseline.indexOf(semFk!.trim())).toBeLessThan(varredura);
    expect(baseline.indexOf(soFk!.trim())).toBeGreaterThan(baseline.indexOf("create table if not exists public.attendant_sectors"));
    await pool.query(corpo);
    const r = await query("select count(*)::int n from information_schema.columns where table_schema='public' and table_name='conversations' and column_name='sector_id'");
    expect(r.rows[0].n).toBe(1);
  });

  it("nenhuma função nova é alcançável por anon nem por authenticated", async () => {
    const funcoes = await query(
      `select p.proname,
              has_function_privilege('anon', p.oid, 'execute') anon,
              has_function_privilege('authenticated', p.oid, 'execute') autenticado
         from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and (p.proname like 'fn_menu_fila_%' or p.proname='fn_conversation_setor_por_episodio')`,
    );
    expect(funcoes.rows.map((f) => f.proname).sort()).toEqual([
      "fn_conversation_setor_por_episodio",
      "fn_menu_fila_abrir",
      "fn_menu_fila_escolher",
      "fn_menu_fila_invalida",
      "fn_menu_fila_sair",
      "fn_menu_fila_vencer",
    ]);
    for (const f of funcoes.rows) {
      expect(f.anon, f.proname).toBe(false);
      expect(f.autenticado, f.proname).toBe(false);
    }
  });

  it("a tabela é só do servidor: ninguém mais lê nem grava", async () => {
    const p = await query(
      `select has_table_privilege('anon','public.conversation_queue_menus','select') anon,
              has_table_privilege('authenticated','public.conversation_queue_menus','select') autenticado,
              (select relrowsecurity from pg_class where oid='public.conversation_queue_menus'::regclass) rls`,
    );
    expect(p.rows[0]).toEqual({ anon: false, autenticado: false, rls: true });
  });
});

describe("isolamento entre organizações", () => {
  it("o banco recusa setor de outra empresa na conversa", async () => {
    const a = await criarEmpresa();
    const b = await criarEmpresa();
    const c = await novaConversa(a);
    await expect(
      query("update conversations set sector_id=$1 where organization_id=$2 and id=$3", [b.vendas, a.org, c.conversa]),
    ).rejects.toThrow(/conversations_sector_da_mesma_empresa_fkey/);
    await query("update conversations set sector_id=$1 where organization_id=$2 and id=$3", [a.vendas, a.org, c.conversa]);
    expect((await conversaAgora(a, c.conversa)).sector_id).toBe(a.vendas);
  });

  it("a escolha recusa setor de outra empresa e não mexe em nada", async () => {
    const a = await criarEmpresa();
    const b = await criarEmpresa();
    const c = await novaConversa(a);
    await menu(a, await entrada(a, c, "oi"));
    const m = await linhaDoMenu(a, c.conversa);
    const r = await query("select fn_menu_fila_escolher($1,$2,$3) r", [a.org, m.id, b.vendas]);
    expect(r.rows[0].r).toBe("setor_invalido");
    expect((await conversaAgora(a, c.conversa)).sector_id).toBeNull();
    expect((await linhaDoMenu(a, c.conversa)).status).toBe("aguardando");
  });

  it("uma empresa não alcança o menu nem a conversa da outra", async () => {
    const a = await criarEmpresa();
    const b = await criarEmpresa();
    const c = await novaConversa(a);
    await menu(a, await entrada(a, c, "oi"));
    const m = await linhaDoMenu(a, c.conversa);
    expect((await query("select fn_menu_fila_escolher($1,$2,$3) r", [b.org, m.id, b.vendas])).rows[0].r).toBe("inexistente");
    expect((await query("select fn_menu_fila_sair($1,$2,'encerrado','x') r", [b.org, m.id])).rows[0].r).toBe(false);
    expect((await query("select fn_menu_fila_abrir($1,$2,1,'aguardando',null,now()) r", [b.org, c.conversa])).rows[0].r).toBeNull();
    // Evento de uma empresa apontando para a mensagem da outra.
    const outra = await entrada(a, c, "2");
    expect(await aplicarMenuDeFilas(deps(), { organization_id: b.org, payload: { message_id: outra } })).toMatchObject({
      status: "skipped",
      detail: "mensagem_inexistente",
    });
    expect((await linhaDoMenu(a, c.conversa)).status).toBe("aguardando");
  });
});

describe("a entrada no menu", () => {
  it("desligado por padrão: quem não ligou não recebe menu e o rodízio segue como sempre", async () => {
    const e = await criarEmpresa();
    await query("update organizations set settings=$2 where id=$1", [e.org, JSON.stringify({ routing: { mode: "round_robin" } })]);
    const c = await novaConversa(e);
    const m = await entrada(e, c, "oi");
    expect(await menu(e, m)).toEqual({ status: "skipped" });
    expect(envios).toEqual([]);
    const r = await rodar(e);
    expect(r.outcomes.assigned).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).not.toBeNull();
    expect((await query("select count(*)::int n from conversation_queue_menus where organization_id=$1", [e.org])).rows[0].n).toBe(0);
  });

  it("módulo desligado: nem menu nem retenção", async () => {
    const e = await criarEmpresa();
    await ligarModulo(false);
    const c = await novaConversa(e);
    const m = await entrada(e, c, "oi");
    expect(await menu(e, m)).toMatchObject({ status: "skipped", detail: "modulo_desligado" });
    expect((await rodar(e)).outcomes.assigned).toBe(1);
  });

  it("a primeira mensagem recebe o menu, com a lista de opções, e uma vez só", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    expect(envios).toHaveLength(1);
    expect(envios[0]!.corpo).toBe("Com qual setor?\n\n1 - Vendas\n2 - Suporte");
    const m = await linhaDoMenu(e, c.conversa);
    expect(m.status).toBe("aguardando");
    expect(m.menu_sent_at).not.toBeNull();
  });

  it("não dispara em grupo, para bloqueado, nem onde a IA atende; force_human dispara", async () => {
    const e = await criarEmpresa();
    const contatoGrupo = randomUUID();
    const grupo = randomUUID();
    await query("insert into contacts(id,organization_id,display_name,kind) values($1,$2,'Grupo','whatsapp_group')", [contatoGrupo, e.org]);
    await query("insert into conversations(id,organization_id,contact_id,channel_session_id,status,is_group,group_chat_id) values($1,$2,$3,$4,'open',true,$5)", [grupo, e.org, contatoGrupo, e.canal, `${grupo}@g.us`]);
    const noGrupo = await entrada(e, { conversa: grupo, contato: contatoGrupo, canal: e.canal }, "oi");
    await menu(e, noGrupo);
    expect(envios).toEqual([]);

    const bloqueado = await novaConversa(e);
    await query("update contacts set is_blocked=true where id=$1", [bloqueado.contato]);
    await menu(e, await entrada(e, bloqueado, "oi"));
    expect((await linhaDoMenu(e, bloqueado.conversa)).motivo).toBe("contato_bloqueado");

    const saiu = await novaConversa(e);
    await menu(e, await entrada(e, saiu, "parar"));
    expect((await linhaDoMenu(e, saiu.conversa)).motivo).toBe("pediu_para_sair");
    expect(envios).toEqual([]);

    const comIa = await criarEmpresa();
    await agenteNoCanal(comIa);
    const atendida = await novaConversa(comIa);
    await menu(comIa, await entrada(comIa, atendida, "oi"));
    expect((await linhaDoMenu(comIa, atendida.conversa)).motivo).toBe("ia_atende");
    expect(envios).toEqual([]);
    const humana = await novaConversa(comIa, { forceHuman: true });
    await menu(comIa, await entrada(comIa, humana, "oi"));
    expect((await linhaDoMenu(comIa, humana.conversa)).status).toBe("aguardando");
    expect(envios).toHaveLength(1);
  });

  it("conversa com dono manual não recebe menu e não é tocada", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await query("update conversations set assigned_to_user_id=$1,assignee_kind='user',status='claimed' where id=$2", [CARLA, c.conversa]);
    await menu(e, await entrada(e, c, "oi"));
    expect(envios).toEqual([]);
    expect((await linhaDoMenu(e, c.conversa)).motivo).toBe("tem_dono");
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBe(CARLA);
  });

  it("conversa antiga, em que o contato já tinha falado neste episódio, não ganha menu", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await entrada(e, c, "falei antes de ligarem o menu");
    await menu(e, await entrada(e, c, "falei de novo"));
    expect(envios).toEqual([]);
    expect((await linhaDoMenu(e, c.conversa)).motivo).toBe("nao_e_a_primeira_entrada");
  });

  it("episódio novo pergunta de novo, e o setor do episódio antigo não restringe o novo", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await menu(e, await entrada(e, c, "1"));
    expect((await conversaAgora(e, c.conversa)).sector_id).toBe(e.vendas);
    await tickDepoisDaSaida(e);

    await query("update conversations set status='closed',service_closed_at=now() where id=$1", [c.conversa]);
    envios.length = 0;
    passo += 60;
    const reabre = await entrada(e, c, "voltei");
    const depois = await conversaAgora(e, c.conversa);
    expect(depois.status).toBe("open");
    expect(depois.sector_id).toBeNull();
    await menu(e, reabre);
    expect(envios).toHaveLength(1);
    expect((await linhaDoMenu(e, c.conversa)).status).toBe("aguardando");
  });
});

describe("o rodízio segurado", () => {
  it("antes de o consumidor passar, a conversa recém-chegada espera em vez de ir para alguém", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    const r = await rodar(e);
    expect(r.outcomes.held_aguardando_menu).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBeNull();
  });

  it("o dreno parado não prende a conversa: passada a tolerância, vai para o rodízio", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    const r = await rodar(e, new Date(Date.now() + 6 * 60_000));
    expect(r.outcomes.assigned).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).not.toBeNull();
  });

  it("aguardando escolha: fica retida, sem gastar tentativa e sem aviso", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    const r = await rodar(e);
    expect(r.outcomes.held_aguardando_menu).toBe(1);
    expect(r.outcomes.assigned).toBe(0);
    const ev = await query("select status,attempts,next_attempt_at from event_log where organization_id=$1 and entity_id=$2 and event_type='conversation.routing_requested'", [e.org, c.conversa]);
    expect(ev.rows).toHaveLength(1);
    expect(ev.rows[0].status).toBe("pending");
    expect(ev.rows[0].attempts).toBe(0);
    // Folga de 5 minutos: a fila é FIFO e única, e retida não pode atrasar as novas.
    expect(new Date(ev.rows[0].next_attempt_at).getTime()).toBeGreaterThanOrEqual(AGORA.getTime() + 299_000);
    const aviso = await query("select count(*)::int n from agent_inbox_items where organization_id=$1 and ref_id=$2", [e.org, c.conversa]);
    expect(aviso.rows[0].n).toBe(0);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBeNull();
  });

  it("no modo manual não há o que segurar", async () => {
    const e = await criarEmpresa("manual");
    await novaConversa(e);
    const r = await rodar(e);
    expect(r.outcomes.held_aguardando_menu).toBe(0);
    expect(r.outcomes.skipped_manual).toBe(1);
  });

  it("a escolha no meio do processamento não perde a conversa", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await rodar(e); // retida, evento pendente no futuro
    await menu(e, await entrada(e, c, "1"));
    const ev = await query("select next_attempt_at from event_log where organization_id=$1 and entity_id=$2 and status='pending'", [e.org, c.conversa]);
    expect(new Date(ev.rows[0].next_attempt_at).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBe(ANA);
  });
});

describe("o rodízio por setor", () => {
  async function comEscolha(e: Empresa, resposta: string) {
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await menu(e, await entrada(e, c, resposta));
    return c;
  }

  it("só quem é do setor recebe", async () => {
    const e = await criarEmpresa();
    const c = await comEscolha(e, "2");
    expect((await conversaAgora(e, c.conversa)).sector_id).toBe(e.suporte);
    expect((await linhaDoMenu(e, c.conversa)).status).toBe("escolhido");
    expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBe(BRUNO);
  });

  it("sem ninguém disponível no setor: requeue e aviso, sem escapar para outro setor", async () => {
    const e = await criarEmpresa();
    await query("update organizations set settings = jsonb_set(settings,'{routing,max_retries}','0') where id=$1", [e.org]);
    await query("update attendant_availability set is_available=false where organization_id=$1 and user_id=$2", [e.org, BRUNO]);
    const c = await comEscolha(e, "2");
    const r = await tickDepoisDaSaida(e);
    expect(r.outcomes.requeued_no_eligible).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBeNull();
    const aviso = await query("select count(*)::int n from agent_inbox_items where organization_id=$1 and ref_id=$2 and kind='routing_unassigned'", [e.org, c.conversa]);
    expect(aviso.rows[0].n).toBe(1);
  });

  it("modo manual: grava o setor e não atribui", async () => {
    const e = await criarEmpresa("manual");
    const c = await comEscolha(e, "1");
    await tickDepoisDaSaida(e);
    const depois = await conversaAgora(e, c.conversa);
    expect(depois.sector_id).toBe(e.vendas);
    expect(depois.assigned_to_user_id).toBeNull();
  });

  it("destino padrão do número não vence o setor escolhido", async () => {
    const e = await criarEmpresa();
    await query(
      `insert into channel_routing_policies(organization_id,channel_session_id,default_assignee_user_id) values($1,$2,$3)`,
      [e.org, e.canal, CARLA],
    );
    const politica = await query("select id from channel_routing_policies where organization_id=$1", [e.org]);
    for (const u of USUARIOS) {
      await query("insert into channel_routing_responsibles(organization_id,policy_id,user_id) values($1,$2,$3)", [e.org, politica.rows[0].id, u]);
    }
    const c = await comEscolha(e, "1");
    expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBe(ANA);
  });

  it("responsáveis do canal continuam valendo: é interseção", async () => {
    const e = await criarEmpresa();
    await query("insert into channel_routing_policies(organization_id,channel_session_id) values($1,$2)", [e.org, e.canal]);
    const politica = await query("select id from channel_routing_policies where organization_id=$1", [e.org]);
    // Só o Bruno é responsável do número; a Ana é de Vendas mas não responde por ele.
    await query("insert into channel_routing_responsibles(organization_id,policy_id,user_id) values($1,$2,$3)", [e.org, politica.rows[0].id, BRUNO]);
    const c = await comEscolha(e, "1");
    expect((await tickDepoisDaSaida(e)).outcomes.requeued_no_eligible).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBeNull();
  });

  it("módulo desligado depois da escolha não prende a conversa no setor", async () => {
    const e = await criarEmpresa();
    await query("update attendant_availability set is_available=false where organization_id=$1 and user_id=$2", [e.org, BRUNO]);
    const c = await comEscolha(e, "2");
    await ligarModulo(false);
    expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).not.toBeNull();
  });

  it("apagar o setor solta a conversa, sem apagar a conversa", async () => {
    const e = await criarEmpresa();
    const c = await comEscolha(e, "2");
    await query("delete from attendant_sectors where id=$1", [e.suporte]);
    expect((await conversaAgora(e, c.conversa)).sector_id).toBeNull();
  });
});

describe("a opção inválida", () => {
  it("reenvia no máximo duas vezes; a terceira tira do menu, sem setor, para o rodízio geral", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    envios.length = 0;

    await menu(e, await entrada(e, c, "quero falar com alguém", emSegundos(10)));
    expect(envios).toHaveLength(1);
    expect(envios[0]!.corpo).toBe("Não entendi.\n\n1 - Vendas\n2 - Suporte");
    expect((await linhaDoMenu(e, c.conversa)).invalid_attempts).toBe(1);

    await menu(e, await entrada(e, c, "7", emSegundos(71)));
    expect(envios).toHaveLength(2);
    expect((await linhaDoMenu(e, c.conversa)).invalid_attempts).toBe(2);

    await menu(e, await entrada(e, c, "de novo", emSegundos(132)));
    expect(envios).toHaveLength(2);
    const m = await linhaDoMenu(e, c.conversa);
    expect(m.status).toBe("sem_escolha");
    expect((await conversaAgora(e, c.conversa)).sector_id).toBeNull();

    expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).not.toBeNull();
  });

  it("rajada conta uma vez a cada 60 segundos: as de dentro não respondem nem contam", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    envios.length = 0;

    await menu(e, await entrada(e, c, "tudo bem", emSegundos(10)));
    expect(await menu(e, await entrada(e, c, "preciso de ajuda", emSegundos(20)))).toMatchObject({ detail: "dentro_do_intervalo" });
    expect(await menu(e, await entrada(e, c, "alguém aí", emSegundos(69)))).toMatchObject({ detail: "dentro_do_intervalo" });
    expect(envios).toHaveLength(1);
    expect((await linhaDoMenu(e, c.conversa)).invalid_attempts).toBe(1);

    // Passado o intervalo, conta. A regra de sempre: duas mensagens e a próxima errada sai.
    await menu(e, await entrada(e, c, "e aí", emSegundos(71)));
    expect(envios).toHaveLength(2);
    expect(await menu(e, await entrada(e, c, "de novo", emSegundos(80)))).toMatchObject({ detail: "dentro_do_intervalo" });
    expect((await linhaDoMenu(e, c.conversa)).status).toBe("aguardando");
    await menu(e, await entrada(e, c, "ainda errado", emSegundos(132)));
    expect(envios).toHaveLength(2);
    expect((await linhaDoMenu(e, c.conversa)).status).toBe("sem_escolha");
  });

  it("dentro do intervalo, o número válido continua valendo", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await menu(e, await entrada(e, c, "errado", emSegundos(10)));
    await menu(e, await entrada(e, c, "1", emSegundos(15)));
    expect((await conversaAgora(e, c.conversa)).sector_id).toBe(e.vendas);
  });

  it("a mesma mensagem reprocessada conta uma vez e não reenvia", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    envios.length = 0;
    const errada = await entrada(e, c, "errado");
    await menu(e, errada);
    await menu(e, errada);
    expect(envios).toHaveLength(1);
    expect((await linhaDoMenu(e, c.conversa)).invalid_attempts).toBe(1);
  });

  it("o que o contato escreveu antes de o menu sair não conta como resposta", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    const primeira = await entrada(e, c, "oi");
    const rajada = await entrada(e, c, "tudo bem?");
    // O menu só sai um minuto depois da rajada: as duas ficam antes dele.
    await menu(e, primeira, new Date(AGORA.getTime() + (passo + 60) * 1000));
    envios.length = 0;
    expect(await menu(e, rajada)).toMatchObject({ detail: "antes_do_menu" });
    expect(envios).toEqual([]);
    expect((await linhaDoMenu(e, c.conversa)).invalid_attempts).toBe(0);
  });

  it("dono manual no meio do caminho: sai do menu sem mandar nada", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    envios.length = 0;
    await query("update conversations set assigned_to_user_id=$1,assignee_kind='user',status='claimed' where id=$2", [CARLA, c.conversa]);
    await menu(e, await entrada(e, c, "1"));
    expect(envios).toEqual([]);
    expect((await linhaDoMenu(e, c.conversa)).motivo).toBe("dono_manual");
    const depois = await conversaAgora(e, c.conversa);
    expect(depois.assigned_to_user_id).toBe(CARLA);
    expect(depois.sector_id).toBeNull();
  });

  it("quem pede para sair no menu sai sem mais nenhuma mensagem", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    envios.length = 0;
    await menu(e, await entrada(e, c, "parar"));
    expect(envios).toEqual([]);
    expect((await linhaDoMenu(e, c.conversa)).motivo).toBe("pediu_para_sair");
  });
});

describe("menu adiado: reavalia antes de mandar", () => {
  async function adiado(e: Empresa) {
    const c = await novaConversa(e);
    const m = await entrada(e, c, "oi");
    ritmo = { liberado: false, motivo: "espacamento", liberaEm: new Date(AGORA.getTime() + 1500) };
    expect(await menu(e, m)).toMatchObject({ status: "retry" });
    ritmo = { liberado: true };
    return { c, m };
  }

  it("ganhou dono no meio do adiamento: sai sem enviar e não mexe no dono", async () => {
    const e = await criarEmpresa();
    const { c, m } = await adiado(e);
    await query("update conversations set assigned_to_user_id=$1,assignee_kind='user',status='claimed' where id=$2", [CARLA, c.conversa]);
    await menu(e, m);
    expect(envios).toEqual([]);
    expect(await linhaDoMenu(e, c.conversa)).toMatchObject({ status: "encerrado", motivo: "tem_dono" });
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBe(CARLA);
  });

  it("foi encerrada no meio do adiamento: sai sem enviar", async () => {
    const e = await criarEmpresa();
    const { c, m } = await adiado(e);
    await query("update conversations set status='closed' where id=$1", [c.conversa]);
    // Encerrar muda a revisão: a mensagem é de outro episódio, e o prazo fecha a linha.
    expect(await menu(e, m)).toMatchObject({ status: "skipped", detail: "outro_episodio" });
    expect(envios).toEqual([]);
    expect((await rodar(e, new Date(Date.now() + 31 * 60_000))).menus_vencidos).toBe(1);
    expect((await linhaDoMenu(e, c.conversa)).status).toBe("prazo");
    expect((await conversaAgora(e, c.conversa)).status).toBe("closed");
  });

  it("contato bloqueado no meio do adiamento: sai sem enviar", async () => {
    const e = await criarEmpresa();
    const { c, m } = await adiado(e);
    await query("update contacts set is_blocked=true where id=$1", [c.contato]);
    await menu(e, m);
    expect(envios).toEqual([]);
    expect((await linhaDoMenu(e, c.conversa)).motivo).toBe("contato_bloqueado");
  });

  it("uma pessoa respondeu no meio do adiamento: sai sem enviar", async () => {
    const e = await criarEmpresa();
    const { c, m } = await adiado(e);
    await saida(e, c, "user", emSegundos(1));
    await menu(e, m);
    expect(envios).toEqual([]);
    expect((await linhaDoMenu(e, c.conversa)).motivo).toBe("ja_saiu_mensagem_no_episodio");
  });

  it("controle: nada mudou, o menu sai", async () => {
    const e = await criarEmpresa();
    const { m } = await adiado(e);
    await menu(e, m);
    expect(envios).toHaveLength(1);
  });
});

describe("resposta de uma pessoa e saída anterior", () => {
  for (const via of ["user", "crm", "external_device"]) {
    it(`${via} depois do menu conta como dono: o "1" seguinte não escolhe setor`, async () => {
      const e = await criarEmpresa();
      const c = await novaConversa(e);
      await menu(e, await entrada(e, c, "oi"));
      await saida(e, c, via, emSegundos(5));
      envios.length = 0;
      await menu(e, await entrada(e, c, "1"));
      expect(envios).toEqual([]);
      expect(await linhaDoMenu(e, c.conversa)).toMatchObject({ status: "encerrado", motivo: "dono_manual" });
      expect((await conversaAgora(e, c.conversa)).sector_id).toBeNull();
    });
  }

  it("o eco de antes de o menu ser marcado não conta como pessoa", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await saida(e, c, "external_device", emSegundos(-5));
    await menu(e, await entrada(e, c, "1"));
    expect((await conversaAgora(e, c.conversa)).sector_id).toBe(e.vendas);
  });

  it("automação depois do menu não conta como pessoa", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await saida(e, c, "automation", emSegundos(5));
    await menu(e, await entrada(e, c, "1"));
    expect((await conversaAgora(e, c.conversa)).sector_id).toBe(e.vendas);
  });

  for (const [nome, via] of [["de follow-up", "automation"], ["de campanha", "automation"], ["de pessoa", "user"], ["do agente", "ai"]]) {
    it(`já houve saída ${nome} neste episódio: o "1" do contato não recebe menu`, async () => {
      const e = await criarEmpresa();
      const c = await novaConversa(e);
      await saida(e, c, via!, emSegundos(-60));
      await menu(e, await entrada(e, c, "1"));
      expect(envios).toEqual([]);
      expect(await linhaDoMenu(e, c.conversa)).toMatchObject({ status: "dispensado", motivo: "ja_saiu_mensagem_no_episodio" });
      expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
    });
  }

  it("a resposta de fora do horário e a pesquisa de satisfação não impedem o menu", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await saida(e, c, "automation", emSegundos(-60), { resposta_fora_do_horario: true });
    await saida(e, c, "user", emSegundos(-50), { source: "csat" });
    await menu(e, await entrada(e, c, "oi"));
    expect(envios).toHaveLength(1);
  });

  it("saída de antes do último encerramento é de outro episódio e não impede o menu", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await saida(e, c, "user", emSegundos(-3600));
    await query("update conversations set status='closed',service_closed_at=$2 where id=$1", [c.conversa, emSegundos(-1800).toISOString()]);
    await menu(e, await entrada(e, c, "voltei"));
    expect(envios).toHaveLength(1);
  });
});

describe("setor sem atendente ativo", () => {
  it("não vira opção; a escolha do número dele é resposta inválida", async () => {
    const e = await criarEmpresa();
    await query("update user_organizations set revoked_at=now() where organization_id=$1 and user_id=$2", [e.org, BRUNO]);
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    expect(envios[0]!.corpo).toBe("Com qual setor?\n\n1 - Vendas");
    envios.length = 0;
    await menu(e, await entrada(e, c, "2"));
    expect((await conversaAgora(e, c.conversa)).sector_id).toBeNull();
    expect((await linhaDoMenu(e, c.conversa)).invalid_attempts).toBe(1);
    expect(envios[0]!.corpo).toBe("Não entendi.\n\n1 - Vendas");
  });

  it("atendente rebaixado a viewer não conta", async () => {
    const e = await criarEmpresa();
    await query("update user_organizations set role='viewer' where organization_id=$1 and user_id=$2", [e.org, ANA]);
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    expect(envios[0]!.corpo).toBe("Com qual setor?\n\n2 - Suporte");
  });

  it("sem nenhuma opção, sai sem menu e a conversa vai para o rodízio", async () => {
    const e = await criarEmpresa();
    await query("delete from attendant_sector_members where organization_id=$1", [e.org]);
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    expect(envios).toEqual([]);
    expect(await linhaDoMenu(e, c.conversa)).toMatchObject({ status: "dispensado", motivo: "sem_opcao_valida" });
    expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
  });
});

describe("corrida entre a escolha e o rodízio", () => {
  const perguntar = (e: Empresa, c: { conversa: string }, revisao: number, agora: Date) =>
    esperaDoMenu(admin, {
      organizationId: e.org,
      conversationId: c.conversa,
      serviceRevision: revisao,
      setorId: null,
      settings: {
        menu_filas: {
          ativo: true,
          mensagem: "x",
          opcoes: [{ numero: 1, setor_id: e.vendas }],
          mensagem_invalida: "y",
        },
      },
      ultimaEntradaEm: null,
      criadaEm: null,
      agora,
    });

  it("escolhido com o setor velho na mão: olha de novo em vez de distribuir fora do setor", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await menu(e, await entrada(e, c, "1"));
    const { service_revision: revisao } = await conversaAgora(e, c.conversa);
    expect(await perguntar(e, c, revisao, new Date())).toBe("decidindo");
  });

  it("a tolerância impede o laço", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await menu(e, await entrada(e, c, "1"));
    const { service_revision: revisao } = await conversaAgora(e, c.conversa);
    expect(await perguntar(e, c, revisao, new Date(Date.now() + 6 * 60_000))).toBe("nao");
  });

  it("setor apagado depois da escolha: não há o que esperar", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await menu(e, await entrada(e, c, "1"));
    await query("delete from attendant_sectors where id=$1", [e.vendas]);
    const { service_revision: revisao } = await conversaAgora(e, c.conversa);
    expect(await perguntar(e, c, revisao, new Date())).toBe("nao");
  });
});

describe("a saída do menu acorda o evento na hora", () => {
  it("resposta errada esgotada não espera os 5 minutos da retenção", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await rodar(e);
    await query("select fn_menu_fila_sair($1,$2,'sem_escolha','respostas_invalidas')", [e.org, (await linhaDoMenu(e, c.conversa)).id]);
    const ev = await query("select next_attempt_at from event_log where organization_id=$1 and entity_id=$2 and status='pending'", [e.org, c.conversa]);
    expect(new Date(ev.rows[0].next_attempt_at).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
  });

  it("o prazo também: a varredura distribui no mesmo tick, antes da retenção vencer", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await rodar(e);
    await query("update conversation_queue_menus set deadline_at=now() - interval '1 minute' where organization_id=$1", [e.org]);
    const r = await rodar(e, new Date(Date.now() + 1000));
    expect(r.menus_vencidos).toBe(1);
    expect(r.outcomes.assigned).toBe(1);
  });
});

describe("o prazo", () => {
  it("30 minutos sem resposta: sai sem depender de nova mensagem, e o mesmo tick distribui", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    expect((await rodar(e, new Date(AGORA.getTime() + 29 * 60_000))).menus_vencidos).toBe(0);
    expect((await linhaDoMenu(e, c.conversa)).status).toBe("aguardando");

    const depois = new Date(Date.now() + 31 * 60_000);
    const r = await rodar(e, depois);
    expect(r.menus_vencidos).toBe(1);
    expect(r.outcomes.assigned).toBe(1);
    const m = await linhaDoMenu(e, c.conversa);
    expect(m.status).toBe("prazo");
    const conversa = await conversaAgora(e, c.conversa);
    expect(conversa.sector_id).toBeNull();
    expect(conversa.assigned_to_user_id).not.toBeNull();
  });

  it("a resposta inválida renova o prazo: 30 minutos contam da última pergunta", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    const mais = (min: number) => new Date(AGORA.getTime() + min * 60_000);
    await menu(e, await entrada(e, c, "oi"), mais(0));
    passo += 1200;
    await menu(e, await entrada(e, c, "errado"), mais(20));
    expect((await rodar(e, mais(35))).menus_vencidos).toBe(0);
    expect((await rodar(e, mais(51))).menus_vencidos).toBe(1);
  });

  it("a varredura não toca em conversa com dono, nem cria evento para ela", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    await menu(e, await entrada(e, c, "oi"));
    await rodar(e);
    await query("update conversations set assigned_to_user_id=$1,assignee_kind='user',status='claimed' where id=$2", [CARLA, c.conversa]);
    await query("delete from event_log where organization_id=$1 and event_type='conversation.routing_requested'", [e.org]);
    const r = await rodar(e, new Date(Date.now() + 31 * 60_000));
    expect(r.menus_vencidos).toBe(1);
    expect((await conversaAgora(e, c.conversa)).assigned_to_user_id).toBe(CARLA);
    const ev = await query("select count(*)::int n from event_log where organization_id=$1 and event_type='conversation.routing_requested'", [e.org]);
    expect(ev.rows[0].n).toBe(0);
  });

  it("a varredura de uma empresa não vence o menu da outra", async () => {
    const a = await criarEmpresa();
    const b = await criarEmpresa();
    const c = await novaConversa(b);
    await menu(b, await entrada(b, c, "oi"));
    const r = await rodar(a, new Date(Date.now() + 31 * 60_000));
    expect(r.menus_vencidos).toBe(0);
    expect((await linhaDoMenu(b, c.conversa)).status).toBe("aguardando");
  });
});

describe("o envio não prende a conversa", () => {
  it("espaçamento adia sem marcar enviado; teto do dia solta para o rodízio", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    const m = await entrada(e, c, "oi");
    const liberaEm = new Date(AGORA.getTime() + 1500);
    ritmo = { liberado: false, motivo: "espacamento", liberaEm };
    expect(await menu(e, m)).toMatchObject({ status: "retry", retry_at: liberaEm.toISOString() });
    expect(envios).toEqual([]);
    expect((await linhaDoMenu(e, c.conversa)).menu_sent_at).toBeNull();
    ritmo = { liberado: true };
    await menu(e, m);
    expect(envios).toHaveLength(1);

    const outra = await novaConversa(e);
    ritmo = { liberado: false, motivo: "teto_diario", liberaEm: new Date(AGORA.getTime() + 3_600_000) };
    await menu(e, await entrada(e, outra, "oi"));
    const linha = await linhaDoMenu(e, outra.conversa);
    expect(linha.status).toBe("encerrado");
    expect(linha.motivo).toBe("teto_diario");
  });

  it("canal fora do ar: menu retido não prende a conversa nem sai depois", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    statusDoEnvio = "queued";
    motivoDaRetencao = "channel_session_not_working";
    await menu(e, await entrada(e, c, "oi"));
    expect(await linhaDoMenu(e, c.conversa)).toMatchObject({ status: "encerrado", motivo: "canal_fora_do_ar" });
    // O vigia do canal reenvia automação em `queued`: esta não pode estar mais lá.
    const retida = await query("select status from messages where conversation_id=$1 and direction='outbound'", [c.conversa]);
    expect(retida.rows[0].status).toBe("failed");
    expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
  });

  it("controle: `queued` sem motivo é a outra rodada enviando, e o menu segue aberto", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    statusDoEnvio = "queued";
    await menu(e, await entrada(e, c, "oi"));
    const linha = await linhaDoMenu(e, c.conversa);
    expect(linha.status).toBe("aguardando");
    expect(linha.menu_sent_at).not.toBeNull();
  });

  it("envio que falha tira do menu e a conversa vai para o rodízio", async () => {
    const e = await criarEmpresa();
    const c = await novaConversa(e);
    statusDoEnvio = "failed";
    await menu(e, await entrada(e, c, "oi"));
    expect((await linhaDoMenu(e, c.conversa)).motivo).toBe("envio_falhou");
    expect((await tickDepoisDaSaida(e)).outcomes.assigned).toBe(1);
  });
});
