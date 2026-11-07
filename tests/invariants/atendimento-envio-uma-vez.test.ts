import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const canal = vi.hoisted(() => ({
  envios: 0,
  adapter: {} as Record<string, unknown>,
  portao: null as Promise<void> | null,
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
// Só o transporte é dublê, e ele conta: o resto do envio é o `sendMessageHandler` real.
vi.mock("@/lib/channels", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  getAdapter: () => canal.adapter,
}));

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { aplicarMenuDeFilas } from "@/lib/atendimento/menu-filas/handler";
import type { DepsDaResposta } from "@/lib/atendimento/resposta-automatica/deps";
import {
  enviarRespostaAutomatica,
  idDaRespostaAutomatica,
} from "@/lib/atendimento/resposta-automatica/fatos";
import { esquecerMemoDosModulos } from "@/lib/instalacao/modulos";
import type { SendMessageInput } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/admin";

import { pgComoSupabase } from "../pg-como-supabase";
import { routingPgSupabase } from "../support/routing-pg-supabase";

/**
 * A MENSAGEM AUTOMÁTICA SAI UMA VEZ, COM O `sendMessageHandler` DE VERDADE.
 *
 * Os outros arquivos do atendimento trocam o envio por um dublê que faz `on conflict
 * do nothing`, e por isso não enxergam o caminho que importa: a segunda rodada colide
 * na mesma chave com a linha ainda em `queued`, enquanto a primeira espera o provedor.
 * O transporte aqui demora de propósito, para a colisão acontecer nessa janela.
 */
const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 8,
});
const query = (texto: string, args: unknown[] = []) => pool.query(texto, args);
const { client: leitura } = routingPgSupabase(pool);
const real = pgComoSupabase(pool);

const ORG = "ca110a40-0000-4000-8000-00000000000a";
const SESSAO = "ca110a40-0000-4000-8000-00000000000b";
const ANA = "ca110a40-1111-4000-8000-000000000001";
let setor: string;

function esperar(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function esperarAte(condicao: () => boolean) {
  const limite = Date.now() + 60_000;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error("a condição do caso não aconteceu em 60 s");
    await esperar(5);
  }
}

async function novaConversa() {
  const contato = randomUUID();
  const conversa = randomUUID();
  await query("insert into contacts(id,organization_id,display_name,phone_number) values($1,$2,'Cliente',$3)", [
    contato,
    ORG,
    `+5511${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`,
  ]);
  await query("insert into conversations(id,organization_id,contact_id,channel_session_id,status) values($1,$2,$3,$4,'open')", [
    conversa,
    ORG,
    contato,
    SESSAO,
  ]);
  return { contato, conversa };
}

async function entrada(c: { contato: string; conversa: string }, body: string) {
  const id = randomUUID();
  await query(
    `insert into messages(id,organization_id,conversation_id,channel_session_id,contact_id,type,direction,status,body,sent_via,sent_at)
     values($1,$2,$3,$4,$5,'text','inbound','delivered',$6,'external_device',now())`,
    [id, ORG, c.conversa, SESSAO, c.contato, body],
  );
  return id;
}

function deps(): DepsDaResposta {
  return {
    admin: leitura,
    agora: () => new Date(),
    origemDoDreno: () => "worker",
    haAgenteNoNumero: async () => false,
    pacing: { decide: async () => ({ liberado: true }), registraEnvio: async () => {} },
    envia: (_admin, e) => enviarRespostaAutomatica(real, e),
  };
}

const envio = (conversationId: string, chave: string) => ({
  organizationId: ORG,
  conversationId,
  chave,
  atorId: "teste",
  corpo: "Voltamos às 8h.",
  marca: { resposta_fora_do_horario: true },
});

beforeAll(async () => {
  await query("insert into auth.users(id,email) values($1,'envio-uma-vez@invariant.test') on conflict(id) do nothing", [ANA]);
  await query("insert into organizations(id,slug,legal_name,display_name) values($1,'envio-uma-vez','Envio','Envio') on conflict(id) do nothing", [ORG]);
  await query(
    `insert into channel_sessions(id,organization_id,waha_session_name,status,webhook_secret_encrypted)
     values($1,$2,'envio-uma-vez','WORKING','\\x00'::bytea) on conflict(id) do nothing`,
    [SESSAO, ORG],
  );
  await query("insert into user_organizations(user_id,organization_id,role,accepted_at) values($1,$2,'agent',now()) on conflict do nothing", [ANA, ORG]);
  setor = (await query("insert into attendant_sectors(organization_id,name) values($1,'Vendas') returning id", [ORG])).rows[0].id;
  await query("insert into attendant_sector_members(organization_id,sector_id,user_id) values($1,$2,$3)", [ORG, setor, ANA]);
  await query(
    `insert into platform_config(chave,valor) values('MODULO_SETORES','ligado') on conflict(chave) do update set valor=excluded.valor`,
  );
  await query("update organizations set settings=$2 where id=$1", [
    ORG,
    JSON.stringify({
      menu_filas: {
        ativo: true,
        mensagem: "Com qual setor?",
        opcoes: [{ numero: 1, setor_id: setor }],
        mensagem_invalida: "Não entendi.",
      },
    }),
  ]);
  esquecerMemoDosModulos();
  vi.mocked(createAdminClient).mockReturnValue(real as never);
  canal.adapter = {
    codes: { notConfigured: "nao_configurado", sendFailed: "falhou", unknownError: "desconhecido" },
    isConfigured: () => true,
    resolveRecipient: () => "5511999999999@c.us",
    send: async () => {
      canal.envios += 1;
      // O provedor demora: é nesta janela que a outra rodada colide com a linha em `queued`.
      await (canal.portao ?? esperar(250));
      return { externalId: `externo-${randomUUID()}` };
    },
  };
});
afterAll(() => pool.end());
beforeEach(() => {
  canal.envios = 0;
});

describe("a mesma chave, ao mesmo tempo, com o provedor demorando", () => {
  it("menu de filas: rajada com dois drenos manda o menu uma vez só", async () => {
    const c = await novaConversa();
    const m1 = await entrada(c, "oi");
    const m2 = await entrada(c, "tudo bem?");

    // M1 abriu o menu e está preso no provedor, com `menu_sent_at` ainda nulo. É aí que
    // M2 chega. O portão só abre quando M2 terminou ou também chegou ao provedor: um
    // atraso fixo não serve, porque com o banco lento M1 acaba antes e não há colisão.
    let abrirPortao = () => {};
    canal.portao = new Promise<void>((resolve) => {
      abrirPortao = resolve;
    });
    const primeira = aplicarMenuDeFilas(deps(), { organization_id: ORG, payload: { message_id: m1 } });
    await esperarAte(() => canal.envios === 1);
    let segundaTerminou = false;
    const segunda = aplicarMenuDeFilas(deps(), { organization_id: ORG, payload: { message_id: m2 } }).finally(() => {
      segundaTerminou = true;
    });
    await esperarAte(() => segundaTerminou || canal.envios > 1);
    abrirPortao();
    canal.portao = null;
    await Promise.all([primeira, segunda]);

    expect(canal.envios).toBe(1);
    const saidas = await query("select status,sent_via from messages where conversation_id=$1 and direction='outbound'", [c.conversa]);
    expect(saidas.rows).toEqual([{ status: "sent", sent_via: "automation" }]);
  });

  it("resposta de fora do horário: duas rodadas na mesma chave enviam uma vez", async () => {
    const c = await novaConversa();
    const chave = `fora-do-horario:${c.contato}:2026-11-05T18:00`;

    await Promise.all([
      enviarRespostaAutomatica(real, envio(c.conversa, chave)),
      enviarRespostaAutomatica(real, envio(c.conversa, chave)),
    ]);

    expect(canal.envios).toBe(1);
  });

  it("linha que ficou em `queued` não é enviada de novo pela mensagem automática", async () => {
    const c = await novaConversa();
    const chave = `fora-do-horario:${c.contato}:2026-11-05T18:00`;
    await query(
      `insert into messages(id,organization_id,conversation_id,channel_session_id,contact_id,type,direction,status,body,sent_via)
       values($1,$2,$3,$4,$5,'text','outbound','queued','Voltamos às 8h.','automation')`,
      [idDaRespostaAutomatica(chave), ORG, c.conversa, SESSAO, c.contato],
    );

    const devolvida = await enviarRespostaAutomatica(real, envio(c.conversa, chave));

    expect(canal.envios).toBe(0);
    expect(devolvida.status).toBe("queued");
  });

  it("controle: quem não usa o ajuste continua reaproveitando a linha em `queued` e enviando", async () => {
    const c = await novaConversa();
    const id = randomUUID();
    await query(
      `insert into messages(id,organization_id,conversation_id,channel_session_id,contact_id,type,direction,status,body,sent_via)
       values($1,$2,$3,$4,$5,'text','outbound','queued','oi','automation')`,
      [id, ORG, c.conversa, SESSAO, c.contato],
    );

    await sendMessageHandler(
      real,
      { organization_id: ORG, actor: { type: "webhook_source", id: "regra" }, requestId: "controle", internalMessageId: id },
      { conversation_id: c.conversa, type: "text", body: "oi" } as SendMessageInput,
    );

    expect(canal.envios).toBe(1);
  });

  it("o envio real da mensagem automática não mexe na espera da conversa", async () => {
    const c = await novaConversa();
    const entradaEm = "2026-11-04T04:00:00.000Z";
    await query("update conversations set awaiting_since=$2,last_inbound_at=$2,unread_count_for_assignee=3 where id=$1", [c.conversa, entradaEm]);

    await enviarRespostaAutomatica(real, envio(c.conversa, `fora-do-horario:${c.contato}:2026-11-03T18:00`));

    const conversa = await query("select awaiting_since,last_outbound_at,unread_count_for_assignee from conversations where id=$1", [c.conversa]);
    expect(new Date(conversa.rows[0].awaiting_since).toISOString()).toBe(entradaEm);
    expect(conversa.rows[0].last_outbound_at).toBeNull();
    expect(conversa.rows[0].unread_count_for_assignee).toBe(3);
  });
});
