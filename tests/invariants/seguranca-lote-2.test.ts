import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * INTEGRIDADE ENTRE EMPRESAS E REGRA DAS ROTAS NO BANCO (migration 9936).
 *
 * A chave estrangeira simples não passa pela RLS: ela só prova que o id existe. E uma
 * `security definer` não herda a regra da rota que a chama. Cada bloco abaixo recusa o
 * caminho errado e, ao lado, confirma que o caminho legítimo segue aberto, inclusive
 * para a linha antiga que já estava divergente num clone.
 */
const A = "99360000-0000-4000-8000-00000000000a";
const B = "99360000-0000-4000-8000-00000000000b";

const AGENTE_A = "99361111-0000-4000-8000-000000000001";
const COLEGA_A = "99361111-0000-4000-8000-000000000002";
const GERENTE_A = "99361111-0000-4000-8000-000000000003";
const LEITOR_A = "99361111-0000-4000-8000-000000000004";
const ADMIN_A = "99361111-0000-4000-8000-000000000005";
const SAIU_DE_A = "99361111-0000-4000-8000-000000000006";
const PLATAFORMA = "99361111-0000-4000-8000-000000000007";
const AGENTE_B = "99361111-0000-4000-8000-00000000000b";
const COLEGA_B = "99361111-0000-4000-8000-00000000000c";
const GERENTE_B = "99361111-0000-4000-8000-00000000000d";

const CANAL_A = "99362222-0000-4000-8000-00000000000a";
const CANAL_B = "99362222-0000-4000-8000-00000000000b";
const CONTATO_A = "99363333-0000-4000-8000-00000000000a";
const CONTATO_B = "99363333-0000-4000-8000-00000000000b";
const CONVERSA_A = "99364444-0000-4000-8000-00000000000a";
const CONVERSA_B = "99364444-0000-4000-8000-00000000000b";

const FUNIL_A = "99365555-0000-4000-8000-00000000000a";
const FUNIL_A2 = "99365555-0000-4000-8000-0000000000a2";
const FUNIL_B = "99365555-0000-4000-8000-00000000000b";
const ETAPA_A = "99366666-0000-4000-8000-00000000000a";
const ETAPA_A_OUTRA = "99366666-0000-4000-8000-0000000000a1";
const ETAPA_A2 = "99366666-0000-4000-8000-0000000000a2";
const ETAPA_B = "99366666-0000-4000-8000-00000000000b";
const NEGOCIO_A = "99367777-0000-4000-8000-00000000000a";
const NEGOCIO_ANTIGO = "99367777-0000-4000-8000-0000000000a1";

const CONTA_A = "99368888-0000-4000-8000-00000000000a";
const CONTA_B = "99368888-0000-4000-8000-00000000000b";
const CONTA_B2 = "99368888-0000-4000-8000-0000000000b2";
const PLANO_B = "99368888-1000-4000-8000-00000000000b";
const FORMA_B = "99368888-2000-4000-8000-00000000000b";
const SERVICO_A = "99369999-0000-4000-8000-00000000000a";
const SERVICO_B = "99369999-0000-4000-8000-00000000000b";
const COMANDA_A = "9936aaaa-0000-4000-8000-00000000000a";
const COMANDA_B = "9936aaaa-0000-4000-8000-00000000000b";
const COMANDA_B2 = "9936aaaa-0000-4000-8000-0000000000b2";

const NADA = "9936ffff-0000-4000-8000-000000000000";
const VETOR = "(select array_agg(0.01)::vector from generate_series(1, 1536))";

function como(usuario: string, corpo: string): string {
  return lastLine(
    sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${usuario}"}', false);
      ${corpo}
    `),
  );
}

function servidor(corpo: string): string {
  return sql(`set role service_role; ${corpo}`);
}

/** Linha antiga de clone: nasce sem passar pelos gatilhos. */
function legado(corpo: string): void {
  sql(`set session_replication_role = replica; ${corpo}`);
}

function erro(fn: () => unknown): string {
  try {
    fn();
    return "";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

function valor(consulta: string): string {
  return lastLine(sql(consulta));
}

beforeAll(() => {
  const usuarios = [AGENTE_A, COLEGA_A, GERENTE_A, LEITOR_A, ADMIN_A, SAIU_DE_A, PLATAFORMA, AGENTE_B, COLEGA_B, GERENTE_B];
  sql(`
    insert into auth.users (id, email) values
      ${usuarios.map((u, i) => `('${u}', 'lote2-${i}@invariant.test')`).join(",\n      ")}
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${A}', 'lote2-a', 'Empresa A', 'Empresa A'), ('${B}', 'lote2-b', 'Empresa B', 'Empresa B');
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${AGENTE_A}', '${A}', 'agent', now()), ('${COLEGA_A}', '${A}', 'agent', now()),
      ('${GERENTE_A}', '${A}', 'manager', now()), ('${LEITOR_A}', '${A}', 'viewer', now()),
      ('${ADMIN_A}', '${A}', 'admin', now()),
      ('${AGENTE_B}', '${B}', 'agent', now()), ('${COLEGA_B}', '${B}', 'agent', now()),
      ('${GERENTE_B}', '${B}', 'manager', now());
    insert into public.user_organizations (user_id, organization_id, role, accepted_at, revoked_at)
      values ('${SAIU_DE_A}', '${A}', 'agent', now(), now());
    insert into public.platform_admins (user_id, scope, granted_by, reason)
      values ('${PLATAFORMA}', 'full', '${PLATAFORMA}', 'teste');

    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${CANAL_A}', '${A}', 'lote2-a', '\\x00'::bytea), ('${CANAL_B}', '${B}', 'lote2-b', '\\x00'::bytea);
    insert into public.contacts (id, organization_id, display_name) values
      ('${CONTATO_A}', '${A}', 'Contato A'), ('${CONTATO_B}', '${B}', 'Contato B');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status) values
      ('${CONVERSA_A}', '${A}', '${CONTATO_A}', '${CANAL_A}', 'open'),
      ('${CONVERSA_B}', '${B}', '${CONTATO_B}', '${CANAL_B}', 'open');

    insert into public.crm_pipelines (id, organization_id, name, slug) values
      ('${FUNIL_A}', '${A}', 'Funil A', 'funil-a'), ('${FUNIL_A2}', '${A}', 'Funil A2', 'funil-a2'), ('${FUNIL_B}', '${B}', 'Funil B', 'funil-b');
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${ETAPA_A}', '${A}', '${FUNIL_A}', 'Novo', 'novo', 1000),
      ('${ETAPA_A_OUTRA}', '${A}', '${FUNIL_A}', 'Depois', 'depois', 2000),
      ('${ETAPA_A2}', '${A}', '${FUNIL_A2}', 'Novo', 'novo', 1000),
      ('${ETAPA_B}', '${B}', '${FUNIL_B}', 'Novo', 'novo', 1000);
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title) values
      ('${NEGOCIO_A}', '${A}', '${FUNIL_A}', '${ETAPA_A}', 'Negócio A');

    select public.fn_financeiro_provisionar();
    insert into public.financial_accounts (id, organization_id, name) values
      ('${CONTA_A}', '${A}', 'Caixa A'), ('${CONTA_B}', '${B}', 'Caixa B'), ('${CONTA_B2}', '${B}', 'Banco B');
    insert into public.account_plans (id, organization_id, name, direction) values ('${PLANO_B}', '${B}', 'Plano B', 'in');
    insert into public.payment_methods (id, organization_id, name, account_id) values ('${FORMA_B}', '${B}', 'Pix', '${CONTA_B}');
    insert into public.calendar_event_types (id, organization_id, name, slug, duration_minutes, minimum_notice_minutes, service_enabled, booking_mode)
      values ('${SERVICO_A}', '${A}', 'Serviço A', 'servico-a', 40, 0, true, 'collective_unlimited'),
             ('${SERVICO_B}', '${B}', 'Serviço B', 'servico-b', 40, 0, true, 'collective_unlimited');
    insert into public.sales (id, organization_id, number, status) values
      ('${COMANDA_A}', '${A}', 1, 'open'), ('${COMANDA_B}', '${B}', 1, 'open'), ('${COMANDA_B2}', '${B}', 2, 'open');
  `);
});

function item(org: string, comanda: string, extra = "", extraValor = "", total = "100"): string {
  return `insert into public.sale_items (organization_id, sale_id, description, unit_price_cents, total_cents${extra})
    values ('${org}', '${comanda}', 'item', 100, ${total}${extraValor})`;
}

describe("item de comanda", () => {
  it("não entra em comanda de outra empresa, nem pela sessão nem pelo servidor", () => {
    expect(erro(() => como(AGENTE_A, item(A, COMANDA_B)))).toMatch(/item_so_em_comanda_aberta|referencia_fora_da_empresa/);
    expect(erro(() => servidor(item(A, COMANDA_B)))).toContain("referencia_fora_da_empresa");
    expect(erro(() => servidor(item(A, COMANDA_A)))).toBe("");
  });

  it("a finalização soma e comissiona só os itens da própria empresa", () => {
    sql(`insert into public.sale_items (organization_id, sale_id, description, unit_price_cents, total_cents)
         values ('${B}', '${COMANDA_B2}', 'item de B', 1000, 1000);`);
    legado(`insert into public.sale_items
              (organization_id, sale_id, description, attendant_user_id, unit_price_cents, total_cents, commission_percent)
            values ('${A}', '${COMANDA_B2}', 'de fora', '${AGENTE_A}', 50000, 50000, 100);`);
    como(AGENTE_B, `select public.fn_finalizar_comanda('${B}', '${COMANDA_B2}', '${FORMA_B}', 0);`);

    expect(valor(`select total_cents from public.sales where id = '${COMANDA_B2}';`)).toBe("1000");
    expect(valor(`select amount_cents from public.financial_entries where sale_id = '${COMANDA_B2}';`)).toBe("1000");
    expect(valor(`select count(*) from public.commissions where organization_id = '${B}';`)).toBe("0");
  });

  it("total negativo não entra", () => {
    // Desde a 9942 o total mandado pela sessão não vale: o banco refaz a conta da
    // linha. A regra contra o negativo segue de pé para quem grava pelo servidor.
    expect(erro(() => servidor(item(A, COMANDA_A, "", "", "-900")))).toContain("sale_items_total_nao_negativo");
    expect(como(AGENTE_A, `with w as (${item(A, COMANDA_A, "", "", "-900")} returning total_cents) select total_cents from w;`)).toBe("100");
  });

  it("a regra sobrevive a uma nova provisão do módulo", () => {
    sql(`select public.fn_financeiro_provisionar();`);
    const n = valor(`
      select count(*) from pg_trigger
       where tgname = 'trg_referencia_da_mesma_empresa' and not tgisinternal
         and tgrelid in ('public.sales'::regclass, 'public.sale_items'::regclass, 'public.commission_rules'::regclass,
                         'public.financial_entries'::regclass, 'public.payment_methods'::regclass, 'public.recurring_entries'::regclass);`);
    expect(n).toBe("6");
    expect(erro(() => servidor(item(A, COMANDA_B)))).toContain("referencia_fora_da_empresa");
  });
});

describe("referência a objeto de outra empresa no caixa", () => {
  const lancamento = (conta: string, plano = "null") =>
    `insert into public.financial_entries (organization_id, account_id, account_plan_id, direction, amount_cents)
     values ('${A}', '${conta}', ${plano}, 'in', 100)`;

  it("lançamento: id de outra empresa e id inexistente recebem a mesma recusa", () => {
    const deOutra = erro(() => como(AGENTE_A, lancamento(CONTA_B)));
    const inexistente = erro(() => como(AGENTE_A, lancamento(NADA)));
    expect(deOutra).toContain("referencia_fora_da_empresa");
    expect(inexistente).toContain("referencia_fora_da_empresa");
    expect(erro(() => como(AGENTE_A, lancamento(CONTA_A, `'${PLANO_B}'`)))).toContain("referencia_fora_da_empresa");
    expect(erro(() => como(AGENTE_A, lancamento(CONTA_A)))).toBe("");
  });

  it("forma de pagamento e recorrência", () => {
    expect(
      erro(() => como(GERENTE_A, `insert into public.payment_methods (organization_id, name, account_id) values ('${A}', 'x', '${CONTA_B}')`)),
    ).toContain("referencia_fora_da_empresa");
    expect(
      erro(() =>
        como(GERENTE_A, `insert into public.recurring_entries (organization_id, name, account_id, direction, amount_cents, day_of_month)
          values ('${A}', 'x', '${CONTA_B}', 'out', 100, 5)`),
      ),
    ).toContain("referencia_fora_da_empresa");
    expect(
      erro(() => como(GERENTE_A, `insert into public.payment_methods (organization_id, name, account_id) values ('${A}', 'própria', '${CONTA_A}')`)),
    ).toBe("");
  });

  it("item: serviço e atendente precisam ser da empresa, e quem já saiu continua valendo", () => {
    const comServico = (s: string) => item(A, COMANDA_A, ", event_type_id", `, '${s}'`);
    const comAtendente = (u: string) => item(A, COMANDA_A, ", attendant_user_id", `, '${u}'`);
    expect(erro(() => como(AGENTE_A, comServico(SERVICO_B)))).toContain("referencia_fora_da_empresa");
    expect(erro(() => como(AGENTE_A, comAtendente(AGENTE_B)))).toContain("referencia_fora_da_empresa");
    expect(erro(() => como(AGENTE_A, comServico(SERVICO_A)))).toBe("");
    expect(erro(() => como(AGENTE_A, comAtendente(COLEGA_A)))).toBe("");
    expect(erro(() => como(AGENTE_A, comAtendente(SAIU_DE_A)))).toBe("");
    expect(erro(() => como(AGENTE_A, comAtendente(PLATAFORMA)))).toBe("");
  });

  it("a comanda não aponta para forma de pagamento nem contato de outra empresa", () => {
    expect(
      erro(() => como(AGENTE_A, `update public.sales set payment_method_id = '${FORMA_B}' where id = '${COMANDA_A}'`)),
    ).toContain("referencia_fora_da_empresa");
    expect(
      erro(() => como(AGENTE_A, `update public.sales set contact_id = '${CONTATO_B}' where id = '${COMANDA_A}'`)),
    ).toContain("referencia_fora_da_empresa");
    expect(erro(() => como(AGENTE_A, `update public.sales set contact_id = '${CONTATO_A}' where id = '${COMANDA_A}'`))).toBe("");
  });

  it("a conta da outra empresa fica livre para ela apagar", () => {
    erro(() => como(AGENTE_A, lancamento(CONTA_B2)));
    expect(erro(() => sql(`delete from public.financial_accounts where id = '${CONTA_B2}';`))).toBe("");
  });
});

describe("mensagem", () => {
  const mensagem = (org: string, conversa: string, contato: string, canal: string, resto = "'text', 'outbound', 'sent'") =>
    `insert into public.messages (organization_id, conversation_id, contact_id, channel_session_id, type, direction, status, body, sent_at)
     values ('${org}', '${conversa}', '${contato}', '${canal}', ${resto}, 'oi', now())`;

  it("não entra em conversa, contato ou canal de outra empresa, nem pelo servidor", () => {
    expect(erro(() => como(AGENTE_B, mensagem(B, CONVERSA_A, CONTATO_B, CANAL_B)))).toContain("mensagem_fora_da_empresa");
    expect(erro(() => servidor(mensagem(B, CONVERSA_A, CONTATO_B, CANAL_B)))).toContain("mensagem_fora_da_empresa");
    expect(erro(() => servidor(mensagem(A, CONVERSA_A, CONTATO_B, CANAL_A)))).toContain("mensagem_fora_da_empresa");
    expect(erro(() => servidor(mensagem(A, CONVERSA_A, CONTATO_A, CANAL_B)))).toContain("mensagem_fora_da_empresa");
    expect(erro(() => servidor(mensagem(A, CONVERSA_A, CONTATO_A, CANAL_A)))).toBe("");
  });

  it("fala do cliente não entra pela sessão, com ou sem marca", () => {
    const comMarca = `insert into public.messages (organization_id, conversation_id, contact_id, channel_session_id, type, direction, status, body, sent_at, metadata)
      values ('${A}', '${CONVERSA_A}', '${CONTATO_A}', '${CANAL_A}', 'text', 'inbound', 'received', 'oi', now(), '{"historico_importado":"true"}')`;
    expect(erro(() => como(AGENTE_A, comMarca))).toContain("mensagem_de_entrada_so_pelo_servidor");
    expect(
      erro(() => como(AGENTE_A, mensagem(A, CONVERSA_A, CONTATO_A, CANAL_A, "'reaction', 'inbound', 'received'"))),
    ).toContain("mensagem_de_entrada_so_pelo_servidor");
    expect(
      erro(() => como(AGENTE_A, mensagem(A, CONVERSA_A, CONTATO_A, CANAL_A, "'text', 'inbound', 'received'"))),
    ).toContain("reserved_message_received");
  });

  it("a linha antiga de outra empresa não aparece para quem vê a conversa", () => {
    legado(mensagem(B, CONVERSA_A, CONTATO_B, CANAL_B));
    const contar = (org: string) => `select count(*) from public.messages where conversation_id = '${CONVERSA_A}' and organization_id = '${org}';`;
    expect(valor(contar(B))).toBe("1");
    expect(como(LEITOR_A, contar(B))).toBe("0");
    expect(Number(como(LEITOR_A, contar(A)))).toBeGreaterThan(0);
  });
});

describe("etapa do negócio", () => {
  const mover = (etapa: string) => `select count(*) from public.fn_mover_leads_em_lote('${A}', array['${NEGOCIO_A}']::uuid[], '${etapa}');`;

  it("o lote recusa etapa de outro funil e de outra empresa, e aceita a do funil certo", () => {
    expect(erro(() => como(AGENTE_A, mover(ETAPA_A2)))).toContain("etapa_fora_do_funil");
    expect(erro(() => como(AGENTE_A, mover(ETAPA_B)))).toContain("etapa_fora_do_funil");
    expect(valor(`select stage_id from public.crm_leads where id = '${NEGOCIO_A}';`)).toBe(ETAPA_A);
    expect(como(AGENTE_A, mover(ETAPA_A_OUTRA))).toBe("1");
    expect(valor(`select stage_id from public.crm_leads where id = '${NEGOCIO_A}';`)).toBe(ETAPA_A_OUTRA);
  });

  it("nenhuma outra escrita passa, nem a do servidor", () => {
    expect(erro(() => como(AGENTE_A, `update public.crm_leads set stage_id = '${ETAPA_A2}' where id = '${NEGOCIO_A}'`))).toContain(
      "etapa_fora_do_funil",
    );
    expect(
      erro(() => servidor(`insert into public.crm_leads (organization_id, pipeline_id, stage_id, title) values ('${A}', '${FUNIL_A}', '${ETAPA_B}', 'x');`)),
    ).toContain("etapa_fora_do_funil");
  });

  it("negócio antigo divergente segue editável e volta pelo próximo movimento", () => {
    legado(`insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title)
            values ('${NEGOCIO_ANTIGO}', '${A}', '${FUNIL_A}', '${ETAPA_A2}', 'antigo');`);
    expect(erro(() => como(GERENTE_A, `update public.crm_leads set title = 'novo título', stage_id = '${ETAPA_A2}' where id = '${NEGOCIO_ANTIGO}'`))).toBe("");
    expect(erro(() => como(GERENTE_A, `update public.crm_leads set stage_id = '${ETAPA_A}' where id = '${NEGOCIO_ANTIGO}'`))).toBe("");
    expect(valor(`select stage_id from public.crm_leads where id = '${NEGOCIO_ANTIGO}';`)).toBe(ETAPA_A);
  });
});

describe("identidade da conta do Instagram", () => {
  const LINHA = "99362222-1000-4000-8000-00000000000a";

  beforeAll(() => {
    servidor(`insert into public.channel_sessions (id, organization_id, provider, instagram_account_id, webhook_secret_encrypted)
      values ('${LINHA}', '${A}', 'instagram', '1784140000000', '\\x00'::bytea);`);
  });

  it("a sessão de administrador não cria linha com identidade", () => {
    expect(
      erro(() => como(ADMIN_A, `insert into public.channel_sessions (organization_id, provider, instagram_account_id, webhook_secret_encrypted)
        values ('${A}', 'instagram', '1784140000001', '\\x00'::bytea)`)),
    ).toContain("identidade_do_instagram_so_pelo_servidor");
    expect(valor(`select count(*) from public.channel_sessions where instagram_account_id = '1784140000001';`)).toBe("0");
  });

  it("a sessão não troca conta, token nem tipo do canal", () => {
    const recusada = "identidade_do_instagram_so_pelo_servidor";
    expect(erro(() => como(ADMIN_A, `update public.channel_sessions set instagram_account_id = '1784140000002' where id = '${LINHA}'`))).toContain(recusada);
    expect(erro(() => como(ADMIN_A, `update public.channel_sessions set instagram_token_encrypted = 'x' where id = '${LINHA}'`))).toContain(recusada);
    expect(erro(() => como(ADMIN_A, `update public.channel_sessions set provider = 'instagram' where id = '${CANAL_A}'`))).toContain(recusada);
  });

  it("a sessão muda o resto e arquiva, mas não reativa", () => {
    expect(erro(() => como(ADMIN_A, `update public.channel_sessions set display_name = 'novo' where id = '${LINHA}'`))).toBe("");
    expect(erro(() => como(ADMIN_A, `update public.channel_sessions set display_name = 'novo' where id = '${CANAL_A}'`))).toBe("");
    expect(erro(() => como(ADMIN_A, `update public.channel_sessions set archived_at = now() where id = '${LINHA}'`))).toBe("");
    expect(erro(() => como(ADMIN_A, `update public.channel_sessions set archived_at = null where id = '${LINHA}'`))).toContain(
      "identidade_do_instagram_so_pelo_servidor",
    );
  });

  it("o servidor, que recebe o retorno do login, segue gravando", () => {
    expect(
      erro(() => servidor(`update public.channel_sessions set instagram_account_id = '1784140000003', archived_at = null where id = '${LINHA}';`)),
    ).toBe("");
  });
});

describe("retorno idempotente da reserva", () => {
  const CONTATO_R = "99363333-1000-4000-8000-00000000000a";
  const HORA = "2030-03-05T14:00:00Z";
  const reserva = (chave: string) =>
    `select public.fn_appointment_change('${A}', null, null, jsonb_build_object('create_service_booking',
       jsonb_build_object('contact_id', '${CONTATO_R}', 'event_type_id', '${SERVICO_A}', 'starts_at', '${HORA}', 'operation_key', '${chave}')))->>'deduplicated';`;
  const opcao = (ligada: boolean) =>
    sql(`update public.organizations set settings = coalesce(settings, '{}'::jsonb)
           || jsonb_build_object('colegas_podem_mexer_na_agenda', ${ligada}, 'visibility_mode', 'own') where id = '${A}';`);

  beforeAll(() => {
    sql(`insert into public.contacts (id, organization_id, display_name) values ('${CONTATO_R}', '${A}', 'Contato da reserva');`);
    legado(`
      insert into public.calendar_appointments
        (organization_id, event_type_id, title, starts_at, ends_at, status, owner_user_id, contact_id, participant_key, notes,
         created_by_kind, created_by_user_id, source, service_operation_key, service_operation_request)
      values ('${A}', '${SERVICO_A}', 'Do colega', '${HORA}', '2030-03-05T14:40:00Z', 'confirmed', '${COLEGA_A}', '${CONTATO_R}',
        '${CONTATO_R}:primary', 'nota do colega', 'user', '${COLEGA_A}', 'ui', 'chave-do-colega',
        jsonb_build_object('event_type_id', '${SERVICO_A}', 'contact_id', '${CONTATO_R}', 'starts_at', '${HORA}'::timestamptz, 'participant_key', '${CONTATO_R}:primary'));
    `);
    opcao(false);
  });

  it("com a opção desligada, o colega recebe recusa pelos dois retornos", () => {
    expect(erro(() => como(AGENTE_A, reserva("chave-nova-1")))).toContain("appointment_do_colega");
    expect(erro(() => como(AGENTE_A, reserva("chave-do-colega")))).toContain("appointment_do_colega");
  });

  it("o dono e o gerente seguem recebendo o retorno", () => {
    expect(como(COLEGA_A, reserva("chave-do-colega"))).toBe("true");
    expect(como(COLEGA_A, reserva("chave-nova-2"))).toBe("true");
    expect(como(GERENTE_A, reserva("chave-nova-3"))).toBe("true");
  });

  it("com a opção ligada nada muda para o atendente", () => {
    opcao(true);
    try {
      expect(como(AGENTE_A, reserva("chave-nova-4"))).toBe("true");
    } finally {
      opcao(false);
    }
  });
});

describe("devolver a passagem", () => {
  let n = 0;
  function conversa(dono: string | null): string {
    n += 1;
    const sufixo = String(n).padStart(2, "0");
    const contato = `99363333-2000-4000-8000-0000000000${sufixo}`;
    const id = `99364444-2000-4000-8000-0000000000${sufixo}`;
    sql(`
      insert into public.contacts (id, organization_id, display_name) values ('${contato}', '${B}', 'Passagem ${sufixo}');
      insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id, assigned_at)
        values ('${id}', '${B}', '${contato}', '${CANAL_B}', ${dono ? "'claimed'" : "'open'"}, ${dono ? `'${dono}'` : "null"}, ${dono ? "now()" : "null"});
      insert into public.passagens_de_atendimento (organization_id, contact_id, conversation_id, motor, origem, motivo_codigo, body)
        values ('${B}', '${contato}', '${id}', 'engine', 'pedido_explicito', 'requested_human', 'briefing');
      insert into public.agent_inbox_items (organization_id, kind, severity, title, body, ref_kind, ref_id, status)
        values ('${B}', 'handoff', 'critical', 'assumir', 'corpo', 'conversation', '${id}', 'open');
    `);
    return id;
  }
  const devolve = (id: string) => `select public.fn_passagem_devolvida('${B}', '${id}');`;
  const abertas = (id: string) => valor(`select count(*) from public.passagens_de_atendimento where conversation_id = '${id}' and reconhecido_em is null;`);

  it("atendente fora da conversa não fecha, e nada muda", () => {
    const id = conversa(COLEGA_B);
    expect(erro(() => como(AGENTE_B, devolve(id)))).toContain("caller_not_authorized_for_conversation");
    expect(abertas(id)).toBe("1");
    expect(valor(`select status from public.agent_inbox_items where ref_id = '${id}';`)).toBe("open");
  });

  it("o dono, o gerente, a conversa sem dono e o servidor seguem fechando", () => {
    const doColega = conversa(COLEGA_B);
    expect(como(COLEGA_B, devolve(doColega))).toBe("1");
    const doGerente = conversa(COLEGA_B);
    expect(como(GERENTE_B, devolve(doGerente))).toBe("1");
    const semDono = conversa(null);
    expect(como(AGENTE_B, devolve(semDono))).toBe("1");
    const peloCron = conversa(COLEGA_B);
    expect(valor(devolve(peloCron))).toBe("1");
  });
});

describe("resposta da pesquisa de satisfação", () => {
  const CONTATO_S = "99363333-3000-4000-8000-00000000000a";
  const CONVERSA_S = "99364444-3000-4000-8000-00000000000a";
  const situacao = () => valor(`select status || ':' || coalesce(score::text, '-') from public.csat_surveys where conversation_id = '${CONVERSA_S}';`);
  const entrada = (tipo: string, corpo: string, metadata = "{}") =>
    `insert into public.messages (organization_id, conversation_id, contact_id, channel_session_id, type, direction, status, body, sent_at, metadata)
     values ('${A}', '${CONVERSA_S}', '${CONTATO_S}', '${CANAL_A}', '${tipo}', 'inbound', 'received', '${corpo}', now(), '${metadata}');`;

  beforeAll(() => {
    sql(`
      insert into public.contacts (id, organization_id, display_name) values ('${CONTATO_S}', '${A}', 'Contato da pesquisa');
      insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
        values ('${CONVERSA_S}', '${A}', '${CONTATO_S}', '${CANAL_A}', 'resolved');
      insert into public.csat_surveys (organization_id, conversation_id, contact_id, service_revision, status)
        select '${A}', '${CONVERSA_S}', '${CONTATO_S}', service_revision, 'sent'
          from public.conversations where id = '${CONVERSA_S}';
    `);
  });

  it("reação e histórico importado não respondem, nem a sessão", () => {
    servidor(entrada("reaction", "1"));
    expect(situacao()).toBe("sent:-");
    servidor(entrada("text", "5", '{"historico_importado":"true"}'));
    expect(situacao()).toBe("sent:-");
    expect(erro(() => como(LEITOR_A, entrada("text", "5", '{"historico_importado":"true"}')))).not.toBe("");
    expect(erro(() => como(AGENTE_A, entrada("text", "5", '{"historico_importado":"true"}')))).toContain("mensagem_de_entrada_so_pelo_servidor");
    expect(situacao()).toBe("sent:-");
  });

  it("a fala real do cliente, gravada pelo servidor, responde", () => {
    servidor(entrada("text", "4"));
    expect(situacao()).toBe("answered:4");
  });
});

describe("apagamento", () => {
  const AGENTE_RAG = "99360000-1000-4000-8000-00000000000a";
  const FONTE = "99360000-2000-4000-8000-00000000000a";
  const VERSAO = "99360000-3000-4000-8000-00000000000a";
  const CONTATO_RAG = "99363333-4000-4000-8000-00000000000a";
  const CONVERSA_RAG = "99364444-4000-4000-8000-00000000000a";
  const CONTATO_JA = "99363333-4000-4000-8000-00000000000b";
  const CONVERSA_JA = "99364444-4000-4000-8000-00000000000b";

  const trecho = (pos: number, conversa: string, org = A) =>
    `('${org}', '${FONTE}', '${VERSAO}', ${pos}, 'trecho ${pos}', 'h-${pos}-${org}', 2, ${VETOR},
      jsonb_build_object('source_type', 'conversas', 'conversation_id', '${conversa}'))`;
  const contar = (conversa: string) => valor(`select count(*) from public.ai_chunks where metadata->>'conversation_id' = '${conversa}';`);

  beforeAll(() => {
    sql(`
      insert into public.contacts (id, organization_id, display_name) values
        ('${CONTATO_RAG}', '${A}', 'Titular'), ('${CONTATO_JA}', '${A}', 'Antigo');
      insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, usable_for_rag) values
        ('${CONVERSA_RAG}', '${A}', '${CONTATO_RAG}', '${CANAL_A}', 'resolved', true),
        ('${CONVERSA_JA}', '${A}', '${CONTATO_JA}', '${CANAL_A}', 'resolved', true);
      insert into public.ai_agents (id, organization_id, name, system_prompt, kind, is_default)
        values ('${AGENTE_RAG}', '${A}', 'Agente', 'p', 'mcp_agent', false);
      insert into public.ai_knowledge_sources (id, organization_id, agent_id, source_type, name, status, is_active)
        values ('${FONTE}', '${A}', null, 'documento', 'Conversas', 'ready', true);
      insert into public.ai_knowledge_versions (id, organization_id, agent_id, knowledge_source_id, version_number, status, is_active)
        values ('${VERSAO}', '${A}', '${AGENTE_RAG}', null, 1, 'ready', true);
      insert into public.ai_chunks (organization_id, knowledge_source_id, kb_version_id, position, content, content_hash, token_count, embedding, metadata)
        values ${trecho(0, CONVERSA_RAG)}, ${trecho(1, CONVERSA_A)};
    `);
  });

  it("anonimizar tira os trechos da conversa do titular e só os dele", () => {
    expect(contar(CONVERSA_RAG)).toBe("1");
    sql(`select public.fn_lgpd_cascade_redact_contact('${A}', '${CONTATO_RAG}', null);`);
    expect(valor(`select is_anonymized::text from public.contacts where id = '${CONTATO_RAG}';`)).toBe("true");
    expect(contar(CONVERSA_RAG)).toBe("0");
    expect(contar(CONVERSA_A)).toBe("1");
    expect(valor(`select usable_for_rag::text from public.conversations where id = '${CONVERSA_RAG}';`)).toBe("false");
  });

  it("reaplicar a migration num banco com linhas antigas não quebra, limpa o que dá e cura quem já estava anonimizado", () => {
    const CONTA_ERRADA = "99368888-3000-4000-8000-00000000000a";
    const FORMA_ERRADA = "99368888-3000-4000-8000-00000000000b";
    const RECORRENCIA = "99368888-3000-4000-8000-00000000000c";
    const LANCAMENTO = "99368888-3000-4000-8000-00000000000d";
    const ITEM_NEGATIVO = "99368888-3000-4000-8000-00000000000e";
    sql(`select public.fn_lgpd_cascade_redact_contact('${A}', '${CONTATO_JA}', null);`);
    legado(`
      update public.conversations set usable_for_rag = true where id = '${CONVERSA_JA}';
      insert into public.ai_chunks (organization_id, knowledge_source_id, kb_version_id, position, content, content_hash, token_count, embedding, metadata)
        values ${trecho(2, CONVERSA_JA)};
      insert into public.financial_accounts (id, organization_id, name) values ('${CONTA_ERRADA}', '${B}', 'De B');
      insert into public.payment_methods (id, organization_id, name, account_id) values ('${FORMA_ERRADA}', '${A}', 'Errada', '${CONTA_ERRADA}');
      insert into public.recurring_entries (id, organization_id, name, account_id, account_plan_id, direction, amount_cents, day_of_month, is_active)
        values ('${RECORRENCIA}', '${A}', 'Errada', '${CONTA_ERRADA}', '${PLANO_B}', 'out', 100, 5, true);
      insert into public.financial_entries (id, organization_id, account_id, account_plan_id, direction, amount_cents, status, origin)
        values ('${LANCAMENTO}', '${A}', '${CONTA_ERRADA}', '${PLANO_B}', 'in', 100, 'pending', 'manual');
      alter table public.sale_items drop constraint if exists sale_items_total_nao_negativo;
      insert into public.sale_items (id, organization_id, sale_id, event_type_id, description, unit_price_cents, total_cents)
        values ('${ITEM_NEGATIVO}', '${A}', '${COMANDA_A}', '${SERVICO_B}', 'antigo', 100, -50);
    `);

    const migration = readFileSync(
      join(process.cwd(), "supabase/migrations/20261106030000_9936_integridade_entre_empresas_e_funcoes.sql"),
      "utf8",
    );
    expect(erro(() => sql(migration))).toBe("");
    expect(erro(() => sql(migration))).toBe("");

    expect(valor(`select coalesce(account_id::text, '-') from public.payment_methods where id = '${FORMA_ERRADA}';`)).toBe("-");
    expect(valor(`select is_active::text || ':' || coalesce(account_plan_id::text, '-') from public.recurring_entries where id = '${RECORRENCIA}';`)).toBe("false:-");
    expect(valor(`select account_id::text || ':' || coalesce(account_plan_id::text, '-') from public.financial_entries where id = '${LANCAMENTO}';`)).toBe(`${CONTA_ERRADA}:-`);
    expect(valor(`select coalesce(event_type_id::text, '-') || ':' || total_cents from public.sale_items where id = '${ITEM_NEGATIVO}';`)).toBe("-:-50");
    expect(contar(CONVERSA_JA)).toBe("0");
    expect(valor(`select usable_for_rag::text from public.conversations where id = '${CONVERSA_JA}';`)).toBe("false");
    expect(erro(() => sql(`update public.financial_entries set description = 'ainda edita' where id = '${LANCAMENTO}';`))).toBe("");
  });

  it("os rastros do reset saem pela chave de serviço, com o filtro de empresa", () => {
    sql(`
      insert into public.webhook_events_log (organization_id, provider, event_type, external_id, raw_body, valid_signature, status, received_at)
      values ('${A}', 'waha', 'message.any', 'lote2-a', '{"body":"texto"}', true, 'processed', now()),
             ('${B}', 'waha', 'message.any', 'lote2-b', '{"body":"texto"}', true, 'processed', now());
      select public.fn_log_event('${A}', 'contact.updated', jsonb_build_object('contact_id', '${CONTATO_A}'));
      select public.fn_log_event('${B}', 'contact.updated', jsonb_build_object('contact_id', '${CONTATO_B}'));
    `);
    const antesB = valor(`select count(*) from public.event_log where organization_id = '${B}';`);

    servidor(`
      delete from public.webhook_events_log where organization_id = '${A}';
      delete from public.event_log where organization_id = '${A}'
        and entity_kind in ('message', 'conversation', 'conversation_note', 'contact', 'crm_lead', 'lead');
      delete from public.ai_chunks where organization_id = '${A}' and metadata->>'conversation_id' is not null;
    `);

    expect(valor(`select count(*) from public.webhook_events_log where organization_id = '${A}';`)).toBe("0");
    expect(valor(`select count(*) from public.webhook_events_log where organization_id = '${B}';`)).toBe("1");
    expect(valor(`select count(*) from public.event_log where organization_id = '${A}' and entity_kind in ('message', 'contact');`)).toBe("0");
    expect(valor(`select count(*) from public.event_log where organization_id = '${B}';`)).toBe(antesB);
    expect(contar(CONVERSA_A)).toBe("0");
  });
});
