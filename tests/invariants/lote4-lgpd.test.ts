/**
 * CONTATO PESSOAL FORA DA OPERAÇÃO TAMBÉM PELA REST E PELO TEMPO REAL (migration 9960).
 *
 * Spec 21 e decisão do dono: ninguém abre o conteúdo de contato pessoal pela
 * operação, em nenhum papel. As rotas da conversa e do histórico já recusavam,
 * mas a RLS só olhava a marca no ramo de participante de `conversations_select`:
 * quem tinha escopo lia a conversa, as mensagens, as notas e o resumo do agente
 * direto pela REST, e o `postgres_changes` do Realtime (que aplica a mesma RLS)
 * entregava tudo.
 *
 * O que se mede aqui, sob o papel `authenticated` com os claims de cada pessoa,
 * como o PostgREST e o Realtime fazem:
 *  - conversa, mensagem, nota e resumo do contato pessoal: 0 linha para dono,
 *    gerente, atendente responsável, observador e admin da plataforma;
 *  - CONTROLE: a conversa de contato comum segue com 1 linha para cada um, e o
 *    servidor (dono da tabela) segue vendo a pessoal;
 *  - a função que lista os contatos pessoais não é executável por `anon`, e a
 *    consulta da caixa de entrada a resolve num subplano único, sem custo por
 *    linha.
 *
 * Sabotagem prevista: sem as três policies restritivas, os casos de "0 linha"
 * caem (a REST volta a entregar) e o de catálogo também; os controles seguem
 * verdes.
 *
 * Namespace fa420000 (frente lgpd do lote 4).
 */
import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./psql-transporte";

const ORG = "fa420000-0000-4000-8000-000000000001";
const DONO = "fa420000-1111-4000-8000-000000000001";
const GERENTE = "fa420000-1111-4000-8000-000000000002";
const ATENDENTE = "fa420000-1111-4000-8000-000000000003";
const OBSERVADOR = "fa420000-1111-4000-8000-000000000004";
const PLATAFORMA = "fa420000-1111-4000-8000-000000000005";
const SESSAO = "fa420000-2222-4000-8000-000000000001";
const PESSOAL = "fa420000-3333-4000-8000-000000000001";
const COMUM = "fa420000-3333-4000-8000-000000000002";
const CONVERSA_PESSOAL = "fa420000-4444-4000-8000-000000000001";
const CONVERSA_COMUM = "fa420000-4444-4000-8000-000000000002";
const MSG_PESSOAL = "fa420000-5555-4000-8000-000000000001";
const MSG_COMUM = "fa420000-5555-4000-8000-000000000002";

const PESSOAS = { DONO, GERENTE, ATENDENTE, OBSERVADOR, PLATAFORMA } as const;

function numero(saida: string): number {
  const linhas = saida.split("\n").filter((l) => l.startsWith("SONDA="));
  if (linhas.length !== 1 || !/^SONDA=\d+$/.test(linhas[0] ?? "")) {
    throw new Error(`sonda sem resultado numérico único: ${saida}`);
  }
  return Number(linhas[0]!.slice("SONDA=".length));
}

function contarComo(quem: string, consulta: string): number {
  return numero(
    sql(`begin;
      set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${quem}"}', true);
      select 'SONDA=' || (${consulta})::text;
      rollback;`),
  );
}

const conversa = (id: string) =>
  `select count(*) from public.conversations where organization_id = '${ORG}' and id = '${id}'`;
const mensagem = (id: string) =>
  `select count(*) from public.messages where organization_id = '${ORG}' and id = '${id}'`;
const nota = (conversaId: string) =>
  `select count(*) from public.conversation_notes where organization_id = '${ORG}' and conversation_id = '${conversaId}'`;
const resumo = (conversaId: string) =>
  `select count(*) from public.lead_checkpoints where organization_id = '${ORG}' and conversation_id = '${conversaId}'`;

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${DONO}', 'lote4-lgpd-dono@invariant.test'),
      ('${GERENTE}', 'lote4-lgpd-gerente@invariant.test'),
      ('${ATENDENTE}', 'lote4-lgpd-atendente@invariant.test'),
      ('${OBSERVADOR}', 'lote4-lgpd-observador@invariant.test'),
      ('${PLATAFORMA}', 'lote4-lgpd-plataforma@invariant.test')
      on conflict (id) do nothing;

    insert into public.organizations (id, slug, legal_name, display_name, settings)
      values ('${ORG}', 'lote4-lgpd', 'Lote 4 LGPD', 'Lote 4 LGPD', '{}'::jsonb)
      on conflict (id) do nothing;

    insert into public.user_organizations (user_id, organization_id, role, accepted_at, revoked_at) values
      ('${DONO}', '${ORG}', 'admin', now(), null),
      ('${GERENTE}', '${ORG}', 'manager', now(), null),
      ('${ATENDENTE}', '${ORG}', 'agent', now(), null),
      ('${OBSERVADOR}', '${ORG}', 'viewer', now(), null)
      on conflict (user_id, organization_id) do update
        set role = excluded.role, accepted_at = excluded.accepted_at, revoked_at = null;

    insert into public.platform_admins (user_id, granted_by, scope, mfa_required, reason)
      values ('${PLATAFORMA}', '${DONO}', 'full', false, 'fixture do invariante lote4-lgpd')
      on conflict (user_id) do nothing;

    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${SESSAO}', '${ORG}', 'lote4-lgpd', '\\x00'::bytea)
      on conflict (id) do nothing;

    insert into public.contacts (id, organization_id, display_name, is_personal) values
      ('${PESSOAL}', '${ORG}', 'Contato Pessoal Sintético', true),
      ('${COMUM}', '${ORG}', 'Contato Comum Sintético', false)
      on conflict (id) do update set is_personal = excluded.is_personal;

    insert into public.conversations
      (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id, assignee_kind) values
      ('${CONVERSA_PESSOAL}', '${ORG}', '${PESSOAL}', '${SESSAO}', 'open', '${ATENDENTE}', 'user'),
      ('${CONVERSA_COMUM}', '${ORG}', '${COMUM}', '${SESSAO}', 'open', '${ATENDENTE}', 'user')
      on conflict (id) do nothing;

    insert into public.messages
      (id, organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body, sent_via) values
      ('${MSG_PESSOAL}', '${ORG}', '${CONVERSA_PESSOAL}', '${SESSAO}', '${PESSOAL}', 'text', 'outbound', 'sent', 'Mensagem sintética pessoal', 'crm'),
      ('${MSG_COMUM}', '${ORG}', '${CONVERSA_COMUM}', '${SESSAO}', '${COMUM}', 'text', 'outbound', 'sent', 'Mensagem sintética comum', 'crm')
      on conflict (id) do nothing;

    insert into public.conversation_notes (organization_id, conversation_id, body, created_by_user_id)
      select '${ORG}', c.id, 'Nota sintética', '${DONO}'
        from public.conversations c
       where c.id in ('${CONVERSA_PESSOAL}', '${CONVERSA_COMUM}')
         and not exists (select 1 from public.conversation_notes n where n.conversation_id = c.id);

    insert into public.lead_checkpoints (organization_id, contact_id, conversation_id, rolling_summary)
      select '${ORG}', c.contact_id, c.id, 'Resumo sintético'
        from public.conversations c
       where c.id in ('${CONVERSA_PESSOAL}', '${CONVERSA_COMUM}')
         and not exists (select 1 from public.lead_checkpoints k where k.conversation_id = c.id);
  `);
});

describe("migration 9960: contato pessoal fora da leitura pela sessão", () => {
  it("a conversa do contato pessoal não é lida por nenhum papel", () => {
    for (const [papel, quem] of Object.entries(PESSOAS)) {
      expect([papel, contarComo(quem, conversa(CONVERSA_PESSOAL))]).toEqual([papel, 0]);
    }
  });

  it("as mensagens do contato pessoal não são lidas (REST e tempo real)", () => {
    for (const [papel, quem] of Object.entries(PESSOAS)) {
      expect([papel, contarComo(quem, mensagem(MSG_PESSOAL))]).toEqual([papel, 0]);
    }
  });

  it("as notas internas e o resumo do agente do contato pessoal não são lidos", () => {
    for (const [papel, quem] of Object.entries(PESSOAS)) {
      expect([papel, contarComo(quem, nota(CONVERSA_PESSOAL))]).toEqual([papel, 0]);
      expect([papel, contarComo(quem, resumo(CONVERSA_PESSOAL))]).toEqual([papel, 0]);
    }
  });

  it("CONTROLE: a conversa de contato comum segue legível para todos", () => {
    for (const [papel, quem] of Object.entries(PESSOAS)) {
      expect([papel, contarComo(quem, conversa(CONVERSA_COMUM))]).toEqual([papel, 1]);
      expect([papel, contarComo(quem, mensagem(MSG_COMUM))]).toEqual([papel, 1]);
      expect([papel, contarComo(quem, nota(CONVERSA_COMUM))]).toEqual([papel, 1]);
    }
    // O resumo segue a regra de membro (a plataforma não é membro): só a equipe.
    for (const quem of [DONO, GERENTE, ATENDENTE, OBSERVADOR]) {
      expect(contarComo(quem, resumo(CONVERSA_COMUM))).toBe(1);
    }
  });

  it("CONTROLE: o servidor (fora da RLS) segue vendo a conversa pessoal", () => {
    const saida = sql(`select 'SONDA=' || (${conversa(CONVERSA_PESSOAL)})::text;`);
    expect(numero(saida)).toBe(1);
  });

  it("desmarcar o contato devolve a conversa à operação", () => {
    const saida = sql(`begin;
      update public.contacts set is_personal = false where organization_id = '${ORG}' and id = '${PESSOAL}';
      set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${DONO}"}', true);
      select 'SONDA=' || (${conversa(CONVERSA_PESSOAL)})::text;
      rollback;`);
    expect(numero(saida)).toBe(1);
  });

  it("as três policies são RESTRITIVAS de leitura e a função não é executável por anon", () => {
    const policies = sql(`
      select string_agg(tablename || ':' || policyname || ':' || permissive || ':' || cmd, ',' order by tablename)
        from pg_policies
       where schemaname = 'public'
         and policyname in ('conversa_de_contato_pessoal_fora_da_operacao',
                            'mensagem_de_contato_pessoal_fora_da_operacao',
                            'nota_de_contato_pessoal_fora_da_operacao');`)
      .split("\n")
      .pop();
    expect(policies).toBe(
      [
        "conversation_notes:nota_de_contato_pessoal_fora_da_operacao:RESTRICTIVE:SELECT",
        "conversations:conversa_de_contato_pessoal_fora_da_operacao:RESTRICTIVE:SELECT",
        "messages:mensagem_de_contato_pessoal_fora_da_operacao:RESTRICTIVE:SELECT",
      ].join(","),
    );
    const privilegios = sql(`
      select has_function_privilege('anon', 'public.fn_contatos_pessoais_da_sessao()', 'execute')::text
             || ',' || has_function_privilege('authenticated', 'public.fn_contatos_pessoais_da_sessao()', 'execute')::text;`)
      .split("\n")
      .pop();
    expect(privilegios).toBe("false,true");
  });

  it("a caixa de entrada resolve a lista de pessoais uma vez por consulta, não por linha", () => {
    const saida = sql(`begin;
      set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${ATENDENTE}"}', true);
      explain (format json, costs off) select count(*) from public.conversations;
      rollback;`);
    const plano = saida.slice(saida.indexOf("["), saida.lastIndexOf("]") + 1);
    // A função é SQL e o planejador a embute; o que importa é a forma do filtro:
    // a lista vira um subplano HASHED, montado uma vez, e cada linha só consulta
    // a tabela de hash. Um subplano sem "hashed" seria a lista refeita por linha.
    expect(plano).toMatch(/\(contact_id IS NULL\) OR \(NOT \(hashed SubPlan \d+\)\)/);
  });
});
