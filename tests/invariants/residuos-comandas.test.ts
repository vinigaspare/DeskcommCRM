import { beforeAll, describe, expect, it } from "vitest";

import { countAs, lastLine, sql, writeCountAs } from "./gov-helpers";

/**
 * VALORES DA COMANDA E DEMANDA PELO SERVIDOR (migration 9942).
 *
 * - O item da comanda gravado pela sessão tem o total e o percentual de comissão
 *   calculados pelo banco, com a mesma conta das rotas: o valor mandado não vale.
 * - O estorno só vira a comissão da própria empresa.
 * - A finalização só soma e comissiona itens da própria empresa (já fechado na
 *   9936; o caso fica aqui ao lado do estorno, que usa o mesmo cenário).
 * - A demanda é só leitura para a sessão: o encerramento passa por
 *   `fn_demanda_encerrar`, que registra o desfecho.
 */
const A = "f1000000-0000-4000-8000-00000000000a";
const B = "f1000000-0000-4000-8000-00000000000b";

const AGENTE_A = "f1000000-1111-4000-8000-000000000001";
const GERENTE_A = "f1000000-1111-4000-8000-000000000002";
const AGENTE_B = "f1000000-1111-4000-8000-00000000000b";
const GERENTE_B = "f1000000-1111-4000-8000-00000000000c";

const CONTA_A = "f1000000-2222-4000-8000-00000000000a";
const CONTA_B = "f1000000-2222-4000-8000-00000000000b";
const FORMA_A = "f1000000-3333-4000-8000-00000000000a";
const FORMA_B = "f1000000-3333-4000-8000-00000000000b";
const SERVICO_A = "f1000000-4444-4000-8000-00000000000a";
const SERVICO_A2 = "f1000000-4444-4000-8000-0000000000a2";

const COMANDA_A = "f1000000-5555-4000-8000-00000000000a";
const COMANDA_A_FECHA = "f1000000-5555-4000-8000-0000000000a1";
const COMANDA_B = "f1000000-5555-4000-8000-00000000000b";
const ITEM_DE_FORA = "f1000000-6666-4000-8000-0000000000fa";
const ITEM_B = "f1000000-6666-4000-8000-00000000000b";
const COMISSAO_DE_FORA = "f1000000-7777-4000-8000-0000000000fa";

const CANAL_A = "f1000000-8888-4000-8000-00000000000a";
const CONTATO_A = "f1000000-9999-4000-8000-00000000000a";
const DEMANDA_A = "f1000000-aaaa-4000-8000-00000000000a";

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
  return lastLine(sql(`set role service_role; ${corpo}`));
}

/** Linha antiga de clone: nasce sem passar pelos gatilhos. */
function legado(corpo: string): void {
  sql(`set session_replication_role = replica; ${corpo}`);
}

function valor(consulta: string): string {
  return lastLine(sql(consulta));
}

beforeAll(() => {
  const usuarios = [AGENTE_A, GERENTE_A, AGENTE_B, GERENTE_B];
  sql(`
    insert into auth.users (id, email) values
      ${usuarios.map((u, i) => `('${u}', 'residuos-comandas-${i}@invariant.test')`).join(",\n      ")}
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${A}', 'residuos-comandas-a', 'Empresa A', 'Empresa A'),
      ('${B}', 'residuos-comandas-b', 'Empresa B', 'Empresa B');
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${AGENTE_A}', '${A}', 'agent', now()), ('${GERENTE_A}', '${A}', 'manager', now()),
      ('${AGENTE_B}', '${B}', 'agent', now()), ('${GERENTE_B}', '${B}', 'manager', now());

    select public.fn_financeiro_provisionar();
    insert into public.financial_accounts (id, organization_id, name) values
      ('${CONTA_A}', '${A}', 'Caixa A'), ('${CONTA_B}', '${B}', 'Caixa B');
    insert into public.payment_methods (id, organization_id, name, account_id) values
      ('${FORMA_A}', '${A}', 'Pix', '${CONTA_A}'), ('${FORMA_B}', '${B}', 'Pix', '${CONTA_B}');
    insert into public.calendar_event_types (id, organization_id, name, slug, duration_minutes, minimum_notice_minutes, service_enabled, booking_mode)
      values ('${SERVICO_A}', '${A}', 'Corte', 'corte', 40, 0, true, 'collective_unlimited'),
             ('${SERVICO_A2}', '${A}', 'Barba', 'barba', 20, 0, true, 'collective_unlimited');
    insert into public.commission_rules (organization_id, attendant_user_id, event_type_id, percent, is_active) values
      ('${A}', '${AGENTE_A}', '${SERVICO_A}', 30, true),
      ('${A}', '${AGENTE_A}', null, 20, true),
      ('${A}', null, '${SERVICO_A}', 10, true),
      ('${A}', null, '${SERVICO_A2}', 50, false);
    insert into public.sales (id, organization_id, number, status) values
      ('${COMANDA_A}', '${A}', 1, 'open'), ('${COMANDA_A_FECHA}', '${A}', 2, 'open'),
      ('${COMANDA_B}', '${B}', 1, 'open');

    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${CANAL_A}', '${A}', 'residuos-comandas-a', '\\x00'::bytea);
    insert into public.contacts (id, organization_id, display_name) values ('${CONTATO_A}', '${A}', 'Cliente A');
    insert into public.demandas (id, organization_id, contact_id, origem, estado, dono_kind, assunto)
      values ('${DEMANDA_A}', '${A}', '${CONTATO_A}', 'manual', 'aberta', 'ia', 'orçamento');
  `);
});

/** Insere um item pela sessão e devolve "total:percentual" gravados. */
function itemPelaSessao(
  usuario: string,
  comanda: string,
  campos: { atendente?: string | null; servico?: string | null; qtd?: number; preco: number; desconto?: number },
): string {
  const atendente = campos.atendente ? `'${campos.atendente}'` : "null";
  const servico = campos.servico ? `'${campos.servico}'` : "null";
  return como(
    usuario,
    `with w as (
       insert into public.sale_items
         (organization_id, sale_id, event_type_id, description, attendant_user_id,
          quantity, unit_price_cents, discount_cents, total_cents, commission_percent)
       values ('${A}', '${comanda}', ${servico}, 'item', ${atendente},
               ${campos.qtd ?? 1}, ${campos.preco}, ${campos.desconto ?? 0}, 999999, 100)
       returning total_cents, commission_percent)
     select total_cents || ':' || commission_percent::numeric(5,0) from w;`,
  );
}

describe("item da comanda gravado pela sessão", () => {
  it("o total é a conta da linha e o percentual é o da regra, não o que a sessão mandou", () => {
    expect(
      itemPelaSessao(AGENTE_A, COMANDA_A, { atendente: AGENTE_A, servico: SERVICO_A, qtd: 2, preco: 1000, desconto: 500 }),
    ).toBe("1500:30");
  });

  it("a regra segue a ordem das rotas: pessoa e serviço, só a pessoa, só o serviço, senão zero", () => {
    expect(itemPelaSessao(AGENTE_A, COMANDA_A, { atendente: AGENTE_A, preco: 100 })).toBe("100:20");
    expect(itemPelaSessao(AGENTE_A, COMANDA_A, { atendente: GERENTE_A, servico: SERVICO_A, preco: 100 })).toBe("100:10");
    expect(itemPelaSessao(AGENTE_A, COMANDA_A, { preco: 100 })).toBe("100:0");
    // Regra inativa não entra na conta de hoje.
    expect(itemPelaSessao(AGENTE_A, COMANDA_A, { servico: SERVICO_A2, preco: 100 })).toBe("100:0");
    // Desconto maior que a linha não deixa o total negativo.
    expect(itemPelaSessao(AGENTE_A, COMANDA_A, { preco: 100, desconto: 900 })).toBe("0:0");
  });

  it("a edição pela sessão também não fixa total nem percentual", () => {
    const id = como(
      AGENTE_A,
      `select id from public.sale_items where sale_id = '${COMANDA_A}' and unit_price_cents = 1000 limit 1;`,
    );
    expect(
      writeCountAs(
        AGENTE_A,
        `update public.sale_items set total_cents = 888888, commission_percent = 100 where id = '${id}'`,
      ),
    ).toBe(1);
    expect(valor(`select total_cents || ':' || commission_percent::numeric(5,0) from public.sale_items where id = '${id}';`)).toBe(
      "1500:30",
    );
  });

  it("o servidor grava o que calculou", () => {
    expect(
      servidor(`with w as (
         insert into public.sale_items (organization_id, sale_id, description, unit_price_cents, total_cents, commission_percent)
         values ('${A}', '${COMANDA_A}', 'do servidor', 100, 70, 5)
         returning total_cents, commission_percent)
       select total_cents || ':' || commission_percent::numeric(5,0) from w;`),
    ).toBe("70:5");
  });

  it("a finalização comissiona sobre o valor calculado", () => {
    itemPelaSessao(AGENTE_A, COMANDA_A_FECHA, { atendente: AGENTE_A, servico: SERVICO_A, qtd: 2, preco: 1000, desconto: 500 });
    como(AGENTE_A, `select public.fn_finalizar_comanda('${A}', '${COMANDA_A_FECHA}', '${FORMA_A}', 0);`);
    expect(valor(`select total_cents from public.sales where id = '${COMANDA_A_FECHA}';`)).toBe("1500");
    expect(
      valor(`select string_agg(c.amount_cents || ':' || c.percent::numeric(5,0), ',') from public.commissions c
               join public.sale_items i on i.id = c.sale_item_id where i.sale_id = '${COMANDA_A_FECHA}';`),
    ).toBe("450:30");
  });

  it("a regra sobrevive a uma nova provisão do módulo", () => {
    sql(`select public.fn_financeiro_provisionar();`);
    expect(
      valor(`select count(*) from pg_trigger where tgname = 'trg_item_da_comanda_valores_do_servidor'
              and tgrelid = 'public.sale_items'::regclass and not tgisinternal;`),
    ).toBe("1");
    expect(itemPelaSessao(AGENTE_A, COMANDA_A, { atendente: AGENTE_A, preco: 300 })).toBe("300:20");
  });
});

describe("finalização e estorno com item de outra empresa na comanda", () => {
  beforeAll(() => {
    sql(`insert into public.sale_items (id, organization_id, sale_id, description, attendant_user_id, unit_price_cents, total_cents, commission_percent)
         values ('${ITEM_B}', '${B}', '${COMANDA_B}', 'item de B', '${AGENTE_B}', 1000, 1000, 10);`);
    // Linha antiga de clone: item de A preso à comanda de B, com comissão de A.
    legado(`
      insert into public.sale_items (id, organization_id, sale_id, description, attendant_user_id, unit_price_cents, total_cents, commission_percent)
        values ('${ITEM_DE_FORA}', '${A}', '${COMANDA_B}', 'de fora', '${AGENTE_A}', 50000, 50000, 100);
      insert into public.commissions (id, organization_id, sale_item_id, attendant_user_id, percent, amount_cents)
        values ('${COMISSAO_DE_FORA}', '${A}', '${ITEM_DE_FORA}', '${AGENTE_A}', 100, 50000);
    `);
    como(AGENTE_B, `select public.fn_finalizar_comanda('${B}', '${COMANDA_B}', '${FORMA_B}', 0);`);
  });

  it("a finalização soma e comissiona só o item da própria empresa (já fechado na 9936)", () => {
    expect(valor(`select total_cents from public.sales where id = '${COMANDA_B}';`)).toBe("1000");
    expect(valor(`select count(*) from public.commissions where organization_id = '${B}';`)).toBe("1");
  });

  it("o estorno vira a comissão da comanda e deixa a de outra empresa como estava", () => {
    como(GERENTE_B, `select public.fn_estornar_comanda('${B}', '${COMANDA_B}', 'teste');`);
    expect(
      valor(`select c.status from public.commissions c where c.sale_item_id = '${ITEM_B}';`),
    ).toBe("reversed");
    expect(
      valor(`select status || ':' || coalesce(reversed_at::text, '-') from public.commissions where id = '${COMISSAO_DE_FORA}';`),
    ).toBe("pending:-");
  });
});

describe("demanda pela sessão", () => {
  it("o atendente lê a demanda da própria empresa", () => {
    expect(countAs(AGENTE_A, `select count(*) from public.demandas where id = '${DEMANDA_A}';`)).toBe(1);
  });

  it("o atendente não encerra, não apaga e não cria demanda direto", () => {
    expect(
      writeCountAs(
        AGENTE_A,
        `update public.demandas set fechada_em = now(), desfecho = 'resolvida', estado = 'resolvida', encerrada_por = '${AGENTE_A}'
          where id = '${DEMANDA_A}'`,
      ),
    ).toBe(0);
    expect(writeCountAs(AGENTE_A, `update public.demandas set proximo_passo = 'x' where id = '${DEMANDA_A}'`)).toBe(0);
    expect(writeCountAs(AGENTE_A, `delete from public.demandas where id = '${DEMANDA_A}'`)).toBe(0);
    expect(
      writeCountAs(
        AGENTE_A,
        `insert into public.demandas (organization_id, contact_id, origem, estado, dono_kind)
           values ('${A}', '${CONTATO_A}', 'manual', 'aberta', 'ia')`,
      ),
    ).toBe(0);
    expect(
      writeCountAs(GERENTE_A, `update public.demandas set fechada_em = now(), desfecho = 'resolvida' where id = '${DEMANDA_A}'`),
    ).toBe(0);
    expect(valor(`select coalesce(fechada_em::text, 'aberta') from public.demandas where id = '${DEMANDA_A}';`)).toBe("aberta");
  });

  it("a demanda não tem regra de escrita para a sessão", () => {
    expect(
      valor(`select count(*) from pg_policies where schemaname = 'public' and tablename = 'demandas'
              and permissive = 'PERMISSIVE' and cmd <> 'SELECT';`),
    ).toBe("0");
  });

  it("a porta do servidor segue encerrando, com o desfecho", () => {
    const revisao = valor(`select revision from public.demandas where id = '${DEMANDA_A}';`);
    servidor(`select id from public.fn_demanda_encerrar('${A}', '${DEMANDA_A}', ${revisao}, 'resolvida', '${AGENTE_A}');`);
    expect(
      valor(`select desfecho || ':' || estado || ':' || (fechada_em is not null) from public.demandas where id = '${DEMANDA_A}';`),
    ).toBe("resolvida:resolvida:true");
  });
});
