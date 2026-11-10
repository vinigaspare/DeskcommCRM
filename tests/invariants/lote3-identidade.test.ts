import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { indexExists, lastLine, sql } from "./gov-helpers";

/**
 * IDENTIDADE ENTRE EMPRESAS (migration 9956), no banco.
 *
 * - A loja da Nuvemshop fica numa empresa só: a deduplicação preserva a linha
 *   ligada mais antiga (as outras ficam gravadas, desligadas, com o id movido),
 *   o índice único impede a repetição, e só o servidor grava `store_metadata`.
 * - A página do Lead Ads (`webhook_sources.meta_page_id`) e o id da sessão de
 *   voz (`channel_sessions.wacalls_session_id`) só são gravados pelo servidor;
 *   a sessão pode limpar.
 * - Abaixo de gerente, a sessão só grava a própria pessoa como autora da
 *   atividade do negócio; gerente registra em nome de outra pessoa.
 * - Apagar a agência já encerrava os vínculos `via_agencia` dela nas empresas
 *   clientes (9945); agora revoga também os tokens dessas pessoas ali e os
 *   convites pendentes para gente da agência. Convite de admin para quem não é
 *   da agência fica, mesmo mandado pela agência.
 */

const id = (n: number) => `fd000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG_A = id(1);
const ORG_B = id(2);
const ORG_C = id(3);
const VIEWER_A = id(11);
const MANAGER_A = id(12);
const ADMIN_A = id(13);
const DE_FORA = id(14);
const PIPELINE = id(21);
const STAGE = id(22);
const LEAD = id(23);
const FONTE = id(24);
const CANAL_VOZ = id(25);

const AGENCIA = id(31);
const CLIENTE = id(32);
const DONO_CLIENTE = id(33);
const EQUIPE_1 = id(34);
const EQUIPE_2 = id(35);
const TOKEN_EQUIPE = id(36);
const TOKEN_DONO = id(37);

const RAIZ = join(__dirname, "..", "..");
const ABRE = "-- ---- identidade entre empresas: vínculos que só o servidor prova (migration 9956) ----";
const FECHA = "-- ---- fim: identidade entre empresas: vínculos que só o servidor prova (migration 9956) ----";

function bloco(texto: string): string {
  const i = texto.lastIndexOf(ABRE);
  const f = texto.indexOf(FECHA, i);
  if (i < 0 || f < 0) throw new Error("bloco da migration 9956 não encontrado");
  return texto.slice(i, f + FECHA.length);
}

const BASELINE = readFileSync(join(RAIZ, "supabase/baseline.sql"), "utf8");
const MIGRATION = readFileSync(
  join(RAIZ, "supabase/migrations/20261110140000_9956_identidade_entre_empresas.sql"),
  "utf8",
);

function como(userId: string, dml: string): string {
  return sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}","aal":"aal1"}', false);
    ${dml};
    select 'ok';
  `);
}

function recusa(fn: () => unknown): string {
  try {
    fn();
    return "passou";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${VIEWER_A}', 'lote3-ident-viewer@invariant.test'),
      ('${MANAGER_A}', 'lote3-ident-manager@invariant.test'),
      ('${ADMIN_A}', 'lote3-ident-admin@invariant.test'),
      ('${DE_FORA}', 'lote3-ident-fora@invariant.test'),
      ('${DONO_CLIENTE}', 'lote3-ident-dono@invariant.test'),
      ('${EQUIPE_1}', 'lote3-ident-equipe1@invariant.test'),
      ('${EQUIPE_2}', 'lote3-ident-equipe2@invariant.test')
    on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'lote3-ident-a', 'Ident A', 'Ident A'),
      ('${ORG_B}', 'lote3-ident-b', 'Ident B', 'Ident B'),
      ('${ORG_C}', 'lote3-ident-c', 'Ident C', 'Ident C')
    on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${VIEWER_A}', '${ORG_A}', 'viewer', now()),
      ('${MANAGER_A}', '${ORG_A}', 'manager', now()),
      ('${ADMIN_A}', '${ORG_A}', 'admin', now()),
      ('${DE_FORA}', '${ORG_B}', 'admin', now())
    on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug)
      values ('${PIPELINE}', '${ORG_A}', 'Ident', 'lote3-ident') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
      values ('${STAGE}', '${ORG_A}', '${PIPELINE}', 'Novo', 'novo', 1000) on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title)
      values ('${LEAD}', '${ORG_A}', '${PIPELINE}', '${STAGE}', 'Negócio fictício') on conflict do nothing;
    insert into public.webhook_sources (id, organization_id, name, path_token, default_pipeline_id, default_stage_id)
      values ('${FONTE}', '${ORG_A}', 'Fonte fictícia', 'lote3-ident-fonte', '${PIPELINE}', '${STAGE}') on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, provider, wacalls_session_id, webhook_secret_encrypted)
      values ('${CANAL_VOZ}', '${ORG_A}', 'wacalls', 'sessao-de-voz-a', '\\x00'::bytea) on conflict do nothing;
    insert into public.tenant_integrations (organization_id, provider, oauth_access_token_encrypted, webhook_secret_encrypted, status, store_metadata)
      values ('${ORG_A}', 'nuvemshop', '\\x00'::bytea, '\\x00'::bytea, 'healthy', '{"store_id":"900001"}')
      on conflict do nothing;
  `);
}, 60_000);

describe("o bloco da 9956", () => {
  it("é o mesmo no baseline e na migration, entra antes da varredura de anon e reaplica sem erro", () => {
    expect(bloco(BASELINE)).toBe(bloco(MIGRATION));
    expect(BASELINE.lastIndexOf(ABRE)).toBeLessThan(BASELINE.indexOf("-- ---- VARREDURA anon:"));
    sql(`begin; ${bloco(BASELINE)} ${bloco(BASELINE)} rollback;`);
  });

  it("as funções de gatilho não são executáveis por anon nem por authenticated", () => {
    const linha = lastLine(
      sql(`
        select string_agg(f || '=' || has_function_privilege('anon', 'public.' || f || '()', 'execute')::text
                          || '/' || has_function_privilege('authenticated', 'public.' || f || '()', 'execute')::text, ',' order by f)
          from unnest(array['fn_loja_da_integracao_so_pelo_servidor', 'fn_pagina_do_lead_ads_so_pelo_servidor',
                            'fn_sessao_de_voz_so_pelo_servidor', 'fn_autor_da_atividade_e_quem_grava',
                            'fn_agencia_apagada_encerra_vinculos']) as f;
      `),
    );
    expect(linha).not.toContain("true");
  });
});

describe("loja da Nuvemshop: uma empresa por loja", () => {
  it("o índice único existe e recusa a mesma loja em outra empresa", () => {
    expect(indexExists("tenant_integrations_loja_nuvemshop_uk")).toBe(true);
    const erro = recusa(() =>
      sql(`insert into public.tenant_integrations (organization_id, provider, oauth_access_token_encrypted, webhook_secret_encrypted, status, store_metadata)
             values ('${ORG_B}', 'nuvemshop', '\\x00'::bytea, '\\x00'::bytea, 'healthy', '{"store_id":"900001"}');`),
    );
    expect(erro).toContain("tenant_integrations_loja_nuvemshop_uk");
  });

  it("a deduplicação deixa a loja com a empresa ligada mais antiga e não apaga as outras", () => {
    const out = sql(`
      begin;
      drop index public.tenant_integrations_loja_nuvemshop_uk;
      insert into public.tenant_integrations (organization_id, provider, oauth_access_token_encrypted, webhook_secret_encrypted, status, store_metadata, created_at) values
        ('${ORG_B}', 'nuvemshop', '\\x00'::bytea, '\\x00'::bytea, 'disconnected', '{"store_id":"900001"}', '2020-01-01'),
        ('${ORG_C}', 'nuvemshop', '\\x00'::bytea, '\\x00'::bytea, 'healthy', '{"store_id":"900001","nome":"Loja"}', '2030-01-01');
      ${bloco(BASELINE)}
      select string_agg(o.slug || ':' || t.status || ':' || coalesce(t.store_metadata->>'store_id', '-') || ':'
                        || coalesce(t.store_metadata->>'store_id_em_conflito', '-') || ':' || coalesce(t.store_metadata->>'nome', '-'),
                        ',' order by o.slug)
        from public.tenant_integrations t join public.organizations o on o.id = t.organization_id
       where t.organization_id in ('${ORG_A}', '${ORG_B}', '${ORG_C}');
      rollback;
    `);
    expect(out).toContain(
      "lote3-ident-a:healthy:900001:-:-,lote3-ident-b:disconnected:-:900001:-,lote3-ident-c:disconnected:-:900001:Loja",
    );
  });

  it("a sessão de gerente não grava store_metadata; o servidor grava", () => {
    expect(recusa(() => como(MANAGER_A, `update public.tenant_integrations set store_metadata = '{"store_id":"900002"}' where organization_id = '${ORG_A}'`))).toContain(
      "loja_da_integracao_so_pelo_servidor",
    );
    expect(
      recusa(() =>
        como(
          MANAGER_A,
          `insert into public.tenant_integrations (organization_id, provider, oauth_access_token_encrypted, webhook_secret_encrypted, store_metadata)
             values ('${ORG_A}', 'vtex', '\\x00'::bytea, '\\x00'::bytea, '{"store_id":"900003"}')`,
        ),
      ),
    ).toContain("loja_da_integracao_so_pelo_servidor");
    // O resto da linha segue editável pela sessão de gerente.
    expect(como(MANAGER_A, `update public.tenant_integrations set status_reason = 'nota' where organization_id = '${ORG_A}'`)).toContain("ok");
    sql(`begin; update public.tenant_integrations set store_metadata = '{"store_id":"900001","x":1}' where organization_id = '${ORG_A}'; rollback;`);
  });
});

describe("página do Lead Ads e sessão de voz: só o servidor grava", () => {
  it("a sessão de gerente não liga página; desligar segue livre", () => {
    expect(recusa(() => como(MANAGER_A, `update public.webhook_sources set meta_page_id = '1234567' where id = '${FONTE}'`))).toContain(
      "pagina_do_lead_ads_so_pelo_servidor",
    );
    sql(`update public.webhook_sources set meta_page_id = '1234567' where id = '${FONTE}';`);
    expect(como(MANAGER_A, `update public.webhook_sources set meta_page_id = null where id = '${FONTE}'`)).toContain("ok");
    expect(lastLine(sql(`select coalesce(meta_page_id, 'nulo') from public.webhook_sources where id = '${FONTE}';`))).toBe("nulo");
  });

  it("a sessão de admin não troca o id da sessão de voz; limpar segue livre", () => {
    expect(
      recusa(() => como(ADMIN_A, `update public.channel_sessions set wacalls_session_id = 'sessao-de-outra' where id = '${CANAL_VOZ}'`)),
    ).toContain("sessao_de_voz_so_pelo_servidor");
    expect(lastLine(sql(`select wacalls_session_id from public.channel_sessions where id = '${CANAL_VOZ}';`))).toBe("sessao-de-voz-a");
    expect(
      recusa(() =>
        como(
          ADMIN_A,
          `insert into public.channel_sessions (organization_id, provider, wacalls_session_id, webhook_secret_encrypted)
             values ('${ORG_A}', 'wacalls', 'sessao-de-outra', '\\x00'::bytea)`,
        ),
      ),
    ).toContain("sessao_de_voz_so_pelo_servidor");
  });
});

describe("autor da atividade do negócio", () => {
  const atividade = (autor: string | null) =>
    `insert into public.crm_lead_activities (organization_id, lead_id, source_module, type, actor_kind, performed_by_user_id)
       values ('${ORG_A}', '${LEAD}', 'manual', 'note_added', 'user', ${autor ? `'${autor}'` : "null"})`;

  it("abaixo de gerente, só a própria pessoa ou ninguém", () => {
    expect(recusa(() => como(VIEWER_A, atividade(DE_FORA)))).toContain("autor_da_atividade_e_quem_grava");
    expect(recusa(() => como(VIEWER_A, atividade(MANAGER_A)))).toContain("autor_da_atividade_e_quem_grava");
    expect(como(VIEWER_A, atividade(VIEWER_A))).toContain("ok");
    expect(como(VIEWER_A, atividade(null))).toContain("ok");
  });

  it("gerente registra em nome de outra pessoa da equipe", () => {
    expect(como(MANAGER_A, atividade(VIEWER_A))).toContain("ok");
  });
});

describe("excluir a agência encerra os vínculos dela nas clientes", () => {
  it("vínculos via agência, tokens e convites delas caem; o dono e o que é dele ficam", () => {
    sql(`
      insert into public.organizations (id, slug, legal_name, display_name, e_agencia) values
        ('${AGENCIA}', 'lote3-ident-agencia', 'Agência fictícia', 'Agência fictícia', true),
        ('${CLIENTE}', 'lote3-ident-cliente', 'Cliente fictício', 'Cliente fictício', false)
      on conflict do nothing;
      insert into public.agencia_empresas (agencia_id, organization_id) values ('${AGENCIA}', '${CLIENTE}') on conflict do nothing;
      insert into public.user_organizations (user_id, organization_id, role, accepted_at, via_agencia) values
        ('${EQUIPE_1}', '${AGENCIA}', 'admin', now(), false),
        ('${EQUIPE_1}', '${CLIENTE}', 'admin', now(), true),
        ('${EQUIPE_2}', '${CLIENTE}', 'admin', now(), true),
        ('${DONO_CLIENTE}', '${CLIENTE}', 'admin', now(), false)
      on conflict do nothing;
      insert into public.api_tokens (id, organization_id, created_by, name, prefix, token_hash) values
        ('${TOKEN_EQUIPE}', '${CLIENTE}', '${EQUIPE_1}', 'da agência', 'dsk_lote3ia', '\\x01'),
        ('${TOKEN_DONO}', '${CLIENTE}', '${DONO_CLIENTE}', 'do dono', 'dsk_lote3id', '\\x02')
      on conflict do nothing;
      insert into public.team_invites (organization_id, email, role, invited_by, expires_at) values
        ('${CLIENTE}', 'lote3-ident-convite-agencia@invariant.test', 'agent', '${EQUIPE_2}', now() + interval '1 day'),
        ('${CLIENTE}', 'lote3-ident-convite-dono@invariant.test', 'agent', '${DONO_CLIENTE}', now() + interval '1 day'),
        -- para pessoa da agência (membro dela), mesmo mandado pelo dono: cai
        ('${CLIENTE}', 'LOTE3-IDENT-EQUIPE1@invariant.test', 'manager', '${DONO_CLIENTE}', now() + interval '1 day'),
        -- de admin para quem não é da agência, mandado pela agência: fica
        ('${CLIENTE}', 'lote3-ident-novo-dono@invariant.test', 'admin', '${EQUIPE_2}', now() + interval '1 day');
      delete from public.organizations where id = '${AGENCIA}';
    `);
    const vinculos = lastLine(
      sql(`select string_agg(u.email || ':' || (uo.revoked_at is not null), ',' order by u.email)
             from public.user_organizations uo join auth.users u on u.id = uo.user_id
            where uo.organization_id = '${CLIENTE}';`),
    );
    expect(vinculos).toBe(
      "lote3-ident-dono@invariant.test:false,lote3-ident-equipe1@invariant.test:true,lote3-ident-equipe2@invariant.test:true",
    );
    const tokens = lastLine(
      sql(`select string_agg(name || ':' || (revoked_at is not null), ',' order by name) from public.api_tokens where organization_id = '${CLIENTE}';`),
    );
    expect(tokens).toBe("da agência:true,do dono:false");
    const convites = lastLine(
      sql(`select string_agg(email || ':' || (revoked_at is not null), ',' order by email collate "C") from public.team_invites where organization_id = '${CLIENTE}';`),
    );
    expect(convites).toBe(
      "LOTE3-IDENT-EQUIPE1@invariant.test:true,lote3-ident-convite-agencia@invariant.test:true," +
        "lote3-ident-convite-dono@invariant.test:false,lote3-ident-novo-dono@invariant.test:false",
    );
    // A empresa cliente continua de pé, sem o elo com a agência.
    expect(lastLine(sql(`select count(*) from public.organizations where id = '${CLIENTE}';`))).toBe("1");
  });
});
