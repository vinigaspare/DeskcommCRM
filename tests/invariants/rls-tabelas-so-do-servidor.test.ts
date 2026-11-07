import { execFileSync } from "node:child_process";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * As tabelas do Nautilus que só o servidor alcança: RLS ligada, zero policies e
 * nenhum privilégio para anon e authenticated. A tela chega nelas pelas rotas,
 * com a service key e o organization_id da sessão.
 *
 * Elas não cabem em `TABLES` (rls-isolation.test.ts) porque lá o controle
 * positivo pede que o usuário leia a própria linha, e aqui ele não lê nada. A
 * "correção" natural daquele caso vermelho seria criar uma policy, e isso passaria
 * a servir pelo PostgREST texto de mensagem, comentário e token de visitante.
 *
 * Cada tabela tem linha das DUAS empresas antes da medição. Sem isso, um grant
 * com policy `using (true)` devolveria zero linhas e passaria despercebido.
 */

const container = process.env.TEST_DB_CONTAINER;
if (!container) {
  throw new Error("TEST_DB_CONTAINER not set — run this suite via `pnpm test:db` (scripts/test-db.sh)");
}
const containerName: string = container;

function sql(script: string): string {
  return execFileSync(
    "docker",
    ["exec", "-i", containerName, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-tA", "-f", "-"],
    { input: script, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
  ).trim();
}

const ORG_A = "cccccccc-0000-4000-8000-000000000001";
const ORG_B = "dddddddd-0000-4000-8000-000000000002";
const USER_A = "cccccccc-1111-4000-8000-000000000001";
const USER_B = "dddddddd-1111-4000-8000-000000000002";
const SESS_A = "cccccccc-2222-4000-8000-000000000001";
const SESS_B = "dddddddd-2222-4000-8000-000000000002";

const TABELAS = [
  "automation_rule_waits",
  "cliques_em_links",
  "contact_touches",
  "conversation_queue_menus",
  "csat_surveys",
  "email_descadastros",
  "email_dominios",
  "help_articles",
  "instagram_comentarios",
  "lead_recoveries",
  "saved_views",
  "scheduled_messages",
  "site_chat_visitors",
  "team_chat_channels",
  "team_chat_messages",
  "team_chat_reads",
] as const;

function semearEmpresa(org: string, user: string, sess: string, tag: string): string {
  // Só dado fictício (LGPD): e-mail, domínio e nomes de teste.
  return `
    insert into auth.users (id, email) values ('${user}', 'so-servidor-${tag}@invariant.test') on conflict (id) do nothing;
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${org}', 'so-servidor-${tag}', 'So servidor ${tag}', 'So servidor ${tag}') on conflict (id) do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${user}', '${org}', 'admin', now()) on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${sess}', '${org}', 'so-servidor-${tag}', '\\x00'::bytea) on conflict (id) do nothing;
    do $seed$
    declare
      v_contact uuid;
      v_conv uuid;
      v_pipe uuid;
      v_stage uuid;
      v_lead uuid;
      v_regra uuid;
      v_canal uuid;
    begin
      if exists (select 1 from public.help_articles where organization_id = '${org}') then return; end if;
      insert into public.contacts (organization_id, display_name)
        values ('${org}', 'Contato ficticio ${tag}') returning id into v_contact;
      insert into public.conversations (organization_id, contact_id, channel_session_id)
        values ('${org}', v_contact, '${sess}') returning id into v_conv;
      insert into public.crm_pipelines (organization_id, name, slug)
        values ('${org}', 'Funil ${tag}', 'so-servidor-${tag}') returning id into v_pipe;
      insert into public.crm_stages (organization_id, pipeline_id, name, slug, position)
        values ('${org}', v_pipe, 'Novo', 'novo', 1000) returning id into v_stage;
      insert into public.crm_leads (organization_id, pipeline_id, stage_id, title)
        values ('${org}', v_pipe, v_stage, 'Negocio ${tag}') returning id into v_lead;
      insert into public.automation_rules (organization_id, name, trigger_event, actions)
        values ('${org}', 'Regra ${tag}', 'lead.created', '[]'::jsonb) returning id into v_regra;
      insert into public.team_chat_channels (organization_id, tipo, nome)
        values ('${org}', 'canal', 'geral') returning id into v_canal;

      insert into public.automation_rule_waits (organization_id, rule_id, contact_id, evento, acoes, caminho, retomar_em)
        values ('${org}', v_regra, v_contact, '{}'::jsonb, '[]'::jsonb, '0', now() + interval '1 year');
      insert into public.cliques_em_links (organization_id, contact_id, url)
        values ('${org}', v_contact, 'https://exemplo.test/${tag}');
      insert into public.contact_touches (organization_id, contact_id, canal)
        values ('${org}', v_contact, 'manual');
      insert into public.conversation_queue_menus (organization_id, conversation_id, service_revision, status, resolved_at)
        values ('${org}', v_conv, 1, 'dispensado', now());
      insert into public.csat_surveys (organization_id, conversation_id, contact_id, service_revision)
        values ('${org}', v_conv, v_contact, 1);
      insert into public.email_descadastros (organization_id, email_hash, email_mascarado, motivo)
        values ('${org}', repeat('a', 64), 'a***@exemplo.test', 'manual');
      insert into public.email_dominios (organization_id, dominio, resend_domain_id)
        values ('${org}', 'so-servidor-${tag}.exemplo.test', 'dominio-${tag}');
      insert into public.help_articles (organization_id, titulo, slug)
        values ('${org}', 'Artigo ${tag}', 'artigo-${tag}');
      insert into public.instagram_comentarios (organization_id, channel_session_id, comment_id, autor_id, contact_id)
        values ('${org}', '${sess}', 'comentario-${tag}', 'autor-${tag}', v_contact);
      insert into public.lead_recoveries (organization_id, lead_id, contact_id, perdido_em, proximo_em)
        values ('${org}', v_lead, v_contact, now(), now() + interval '1 year');
      insert into public.saved_views (organization_id, user_id, tela, nome)
        values ('${org}', '${user}', 'inbox', 'Visao ${tag}');
      insert into public.scheduled_messages (organization_id, conversation_id, contact_id, body, send_at, created_by)
        values ('${org}', v_conv, v_contact, 'Mensagem ficticia ${tag}', now() + interval '1 year', '${user}');
      insert into public.site_chat_visitors (organization_id, channel_session_id, contact_id, conversation_id, token_hash)
        values ('${org}', '${sess}', v_contact, v_conv, md5('visitante-${tag}'));
      insert into public.team_chat_messages (organization_id, canal_id, autor_id, corpo)
        values ('${org}', v_canal, '${user}', 'Oi ${tag}');
      insert into public.team_chat_reads (organization_id, canal_id, user_id)
        values ('${org}', v_canal, '${user}');
    end
    $seed$;
  `;
}

/** A leitura como quem a tela autentica. Devolve o erro do Postgres, ou as linhas lidas. */
function lerComo(papel: "authenticated" | "anon", tabela: string, org: string, usuario: string): string {
  try {
    return sql(`
      set role ${papel};
      select set_config('request.jwt.claims', '{"sub":"${usuario}"}', false);
      select count(*) from public.${tabela} where organization_id = '${org}';
    `);
  } catch (erro) {
    return String((erro as { stderr?: unknown }).stderr ?? erro);
  }
}

describe("tabelas que só o servidor alcança", () => {
  beforeAll(() => {
    sql(semearEmpresa(ORG_A, USER_A, SESS_A, "a") + semearEmpresa(ORG_B, USER_B, SESS_B, "b"));
  }, 60_000);

  for (const tabela of TABELAS) {
    it(`${tabela}: as duas empresas têm linha antes da medição`, () => {
      const contagem = sql(`select count(distinct organization_id) from public.${tabela} where organization_id in ('${ORG_A}', '${ORG_B}');`);
      expect(contagem).toBe("2");
    });

    it(`${tabela}: RLS ligada, zero policies e nenhum privilégio para anon e authenticated`, () => {
      expect(sql(`select relrowsecurity from pg_class where oid = 'public.${tabela}'::regclass;`)).toBe("t");
      expect(sql(`select count(*) from pg_policies where schemaname = 'public' and tablename = '${tabela}';`)).toBe("0");
      for (const papel of ["anon", "authenticated"]) {
        expect(
          sql(`select has_table_privilege('${papel}', 'public.${tabela}', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE');`),
          `${papel} alcança ${tabela}`,
        ).toBe("f");
      }
    });

    it(`${tabela}: o usuário logado não lê a própria empresa nem a vizinha, e o anon também não`, () => {
      expect(lerComo("authenticated", tabela, ORG_A, USER_A)).toContain("permission denied");
      expect(lerComo("authenticated", tabela, ORG_B, USER_A)).toContain("permission denied");
      expect(lerComo("anon", tabela, ORG_A, USER_A)).toContain("permission denied");
    });
  }
});
