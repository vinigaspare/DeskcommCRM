import { readFileSync } from "node:fs";

import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * A ANONIMIZAÇÃO ALCANÇA OS RASTROS DAS FUNCIONALIDADES NOVAS (migration 9931).
 *
 * `lgpd-redact-unificado-alcanca-pelo-catalogo` prova que o gatilho TEM o comando
 * de cada tabela; aqui a prova é o efeito no banco, pela cascata real: o que tinha
 * de sumir sumiu, o que tinha de ficar ficou, e o vizinho e a outra empresa não
 * mudaram. O último caso reaplica o bloco do baseline em quem já estava anonimizado.
 */

const id = (n: number) => `99310000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = id(1);
const OUTRA_ORG = id(2);
const AUTOR = id(3);
const TEXTO = "Fulana, sua consulta de amanhã";
const ANONIMIZADA = "[mensagem anonimizada]";

interface Pessoa {
  org: string;
  contato: string;
  conversa: string;
  sessao: string;
  regra: string;
  pipeline: string;
  etapa: string;
  negocio: string;
}

function pessoa(base: number, org: string): Pessoa {
  return {
    org,
    contato: id(base),
    conversa: id(base + 1),
    sessao: id(base + 2),
    regra: id(base + 3),
    pipeline: id(base + 4),
    etapa: id(base + 5),
    negocio: id(base + 6),
  };
}

const ALVO = pessoa(100, ORG);
const VIZINHO = pessoa(200, ORG);
const DE_FORA = pessoa(300, OUTRA_ORG);
const JA_ANONIMO = pessoa(400, ORG);

function criarContato(p: Pessoa): void {
  sql(`insert into public.contacts (id, organization_id, name, display_name)
       values ('${p.contato}', '${p.org}', 'Fulana Fictícia', 'Fulana Fictícia');`);
}

function semearRastros(p: Pessoa): void {
  sql(`
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${p.sessao}', '${p.org}', 'lgpd-9931-${p.sessao}', '\\x00'::bytea);
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${p.conversa}', '${p.org}', '${p.contato}', '${p.sessao}', 'open');
    insert into public.automation_rules (id, organization_id, name, trigger_event)
      values ('${p.regra}', '${p.org}', 'Regra ${p.regra}', 'contact.tag_added');
    insert into public.crm_pipelines (id, organization_id, name, slug)
      values ('${p.pipeline}', '${p.org}', 'Funil', 'funil-${p.pipeline.slice(-4)}');
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
      values ('${p.etapa}', '${p.org}', '${p.pipeline}', 'Novo', 'novo', 1000);
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id)
      values ('${p.negocio}', '${p.org}', '${p.pipeline}', '${p.etapa}', 'Negócio', '${p.contato}');

    insert into public.scheduled_messages
        (organization_id, conversation_id, contact_id, body, send_at, created_by, status, sent_at, error_message)
      values
        ('${p.org}', '${p.conversa}', '${p.contato}', '${TEXTO}', now() + interval '1 day', '${AUTOR}', 'pending', null, null),
        ('${p.org}', '${p.conversa}', '${p.contato}', '${TEXTO}', now() - interval '1 day', '${AUTOR}', 'sent', now(), null),
        ('${p.org}', '${p.conversa}', '${p.contato}', '${TEXTO}', now() - interval '2 days', '${AUTOR}', 'failed', null, 'recusado: 5511999990000');

    insert into public.automation_rule_waits
        (organization_id, rule_id, contact_id, evento, acoes, caminho, retomar_em)
      values ('${p.org}', '${p.regra}', '${p.contato}',
        '{"id":"e1","event_type":"instagram.comment_received","entity_id":"${p.contato}","payload":{"text":"${TEXTO}","usuario":"fulana"},"metadata":{"ip":"203.0.113.9"}}'::jsonb,
        '[{"type":"add_tag"}]'::jsonb, '0', now() + interval '1 day');

    insert into public.instagram_comentarios
        (organization_id, channel_session_id, comment_id, contact_id, autor_id, autor_usuario, texto)
      values ('${p.org}', '${p.sessao}', 'c-${p.contato}', '${p.contato}', '178400', 'fulana', '${TEXTO}');

    insert into public.cliques_em_links (organization_id, rule_id, botao_id, contact_id, url)
      values ('${p.org}', '${p.regra}', 'b1', '${p.contato}', 'https://exemplo.test/oferta');

    insert into public.site_chat_visitors
        (organization_id, channel_session_id, contact_id, conversation_id, token_hash)
      values ('${p.org}', '${p.sessao}', '${p.contato}', '${p.conversa}', 'hash-${p.contato}');

    insert into public.csat_surveys
        (organization_id, conversation_id, contact_id, service_revision, attendant_user_id, status, score, error_message)
      values
        ('${p.org}', '${p.conversa}', '${p.contato}', 1, '${AUTOR}', 'answered', 4, null),
        ('${p.org}', '${p.conversa}', '${p.contato}', 2, '${AUTOR}', 'failed', null, 'recusado: 5511999990000');

    insert into public.lead_recoveries (organization_id, lead_id, contact_id, perdido_em, proximo_em)
      values ('${p.org}', '${p.negocio}', '${p.contato}', now(), now() + interval '1 day');
  `);
}

function anonimizar(p: Pessoa): void {
  sql(`select public.fn_lgpd_cascade_redact_contact('${p.org}', '${p.contato}', gen_random_uuid());`);
}

function contar(tabela: string, p: Pessoa, filtro = "true"): number {
  return Number(
    sql(`select count(*) from public.${tabela}
          where organization_id = '${p.org}' and contact_id = '${p.contato}' and (${filtro});`),
  );
}

function agendadas(p: Pessoa): string[] {
  return sql(`select concat_ws('|', status, body, coalesce(cancel_reason, '-'), coalesce(error_message, '-'), (cancelled_at is not null))
                from public.scheduled_messages
               where organization_id = '${p.org}' and contact_id = '${p.contato}'
               order by send_at desc;`).split("\n");
}

/** O bloco que o `update.sh` reaplica, lido do próprio baseline. */
function blocoDoBaseline(): string {
  const baseline = readFileSync("supabase/baseline.sql", "utf8");
  const inicio = baseline.indexOf("-- ---- rastros do contato anonimizado: motivo novo");
  expect(inicio, "bloco da 9931 não encontrado no baseline").toBeGreaterThan(0);
  const proximo = baseline.indexOf("\n-- ---- ", inicio + 10);
  return baseline.slice(inicio, proximo === -1 ? undefined : proximo);
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${AUTOR}', 'lgpd-9931@invariant.test');
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'lgpd-9931', 'LGPD 9931', 'LGPD 9931'),
             ('${OUTRA_ORG}', 'lgpd-9931-outra', 'Outra', 'Outra');
  `);
  for (const p of [ALVO, VIZINHO, DE_FORA]) {
    criarContato(p);
    semearRastros(p);
  }
  anonimizar(ALVO);
  // Anonimizado antes dos rastros existirem: o gatilho não passa por ele, só o bloco.
  criarContato(JA_ANONIMO);
  anonimizar(JA_ANONIMO);
  semearRastros(JA_ANONIMO);
});

describe("9931: o que some, o que fica, e quem não é tocado", () => {
  it("scheduled_messages: o texto sai de toda linha e só a pendente é cancelada", () => {
    expect(agendadas(ALVO)).toEqual([
      `cancelled|${ANONIMIZADA}|contato_anonimizado|-|t`,
      `sent|${ANONIMIZADA}|-|-|f`,
      `failed|${ANONIMIZADA}|-|-|f`,
    ]);
  });

  it("automation_rule_waits: payload e metadata saem; ids, passos e status ficam para a rodada cancelar", () => {
    expect(
      sql(`select concat_ws('|', evento -> 'payload', evento -> 'metadata', evento ->> 'id', evento ->> 'event_type', acoes, status)
             from public.automation_rule_waits where contact_id = '${ALVO.contato}';`),
    ).toBe('{}|{}|e1|instagram.comment_received|[{"type": "add_tag"}]|pendente');
  });

  it("instagram_comentarios, cliques_em_links e site_chat_visitors: as linhas somem", () => {
    for (const tabela of ["instagram_comentarios", "cliques_em_links", "site_chat_visitors"]) {
      expect(contar(tabela, ALVO), tabela).toBe(0);
    }
  });

  it("csat_surveys: o erro sai, a nota e o atendente ficam", () => {
    expect(contar("csat_surveys", ALVO, "error_message is not null")).toBe(0);
    expect(contar("csat_surveys", ALVO, `score = 4 and attendant_user_id = '${AUTOR}'`)).toBe(1);
    expect(contar("csat_surveys", ALVO)).toBe(2);
  });

  it("lead_recoveries: a agenda ativa é parada e a linha fica", () => {
    expect(contar("lead_recoveries", ALVO, "situacao = 'parada' and motivo_do_fim = 'contato_anonimizado'")).toBe(1);
    expect(contar("lead_recoveries", ALVO, "situacao = 'ativa'")).toBe(0);
  });

  it("CONTROLE: o vizinho da empresa e o contato de outra empresa seguem intactos", () => {
    for (const p of [VIZINHO, DE_FORA]) {
      expect(agendadas(p)).toEqual([
        `pending|${TEXTO}|-|-|f`,
        `sent|${TEXTO}|-|-|f`,
        `failed|${TEXTO}|-|recusado: 5511999990000|f`,
      ]);
      expect(contar("automation_rule_waits", p, `evento -> 'payload' ->> 'text' = '${TEXTO}'`)).toBe(1);
      expect(contar("instagram_comentarios", p)).toBe(1);
      expect(contar("cliques_em_links", p)).toBe(1);
      expect(contar("site_chat_visitors", p)).toBe(1);
      expect(contar("csat_surveys", p, "error_message is not null")).toBe(1);
      expect(contar("lead_recoveries", p, "situacao = 'ativa'")).toBe(1);
    }
  });

  it("quem já estava anonimizado: o bloco do baseline conserta, e reaplicar não muda nada", () => {
    // O controle: sem o bloco, os rastros dessa pessoa continuam legíveis.
    expect(agendadas(JA_ANONIMO)[0]).toBe(`pending|${TEXTO}|-|-|f`);
    expect(contar("instagram_comentarios", JA_ANONIMO)).toBe(1);

    sql(blocoDoBaseline());
    const depois = agendadas(JA_ANONIMO);
    expect(depois).toEqual([
      `cancelled|${ANONIMIZADA}|contato_anonimizado|-|t`,
      `sent|${ANONIMIZADA}|-|-|f`,
      `failed|${ANONIMIZADA}|-|-|f`,
    ]);
    expect(contar("automation_rule_waits", JA_ANONIMO, `evento -> 'payload' = '{}'::jsonb and evento -> 'metadata' = '{}'::jsonb`)).toBe(1);
    for (const tabela of ["instagram_comentarios", "cliques_em_links", "site_chat_visitors"]) {
      expect(contar(tabela, JA_ANONIMO), tabela).toBe(0);
    }
    expect(contar("csat_surveys", JA_ANONIMO, "error_message is not null")).toBe(0);
    expect(contar("lead_recoveries", JA_ANONIMO, "situacao = 'parada'")).toBe(1);

    const carimbo = sql(`select max(cancelled_at) from public.scheduled_messages where contact_id = '${JA_ANONIMO.contato}';`);
    sql(blocoDoBaseline());
    expect(agendadas(JA_ANONIMO)).toEqual(depois);
    expect(sql(`select max(cancelled_at) from public.scheduled_messages where contact_id = '${JA_ANONIMO.contato}';`)).toBe(carimbo);

    // O bloco não alcança quem não foi anonimizado.
    expect(agendadas(VIZINHO)[0]).toBe(`pending|${TEXTO}|-|-|f`);
    expect(contar("instagram_comentarios", VIZINHO)).toBe(1);
  });
});
