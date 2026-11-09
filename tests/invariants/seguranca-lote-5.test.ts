import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * A ANONIMIZAÇÃO ALCANÇA O RASTRO DO TURNO DA IA (migration 9941).
 *
 * `agent_turn_traces` guarda o texto do erro do turno e o de cada ferramenta, e não
 * tem chave estrangeira para `contacts`: a cascata guiada pelo catálogo não a vê.
 * Anonimizar o contato apaga esses textos nos rastros dele e das conversas dele, e
 * mantém o resto (estado, nomes das ferramentas, contagens). A cura alcança os
 * contatos que já estavam anonimizados quando o bloco é aplicado.
 */
const ORG = "e5000000-0000-4000-8000-000000000001";
const SESSAO = "e5000000-2222-4000-8000-000000000001";
const ANA = "e5000000-3333-4000-8000-000000000001";
const BETO = "e5000000-3333-4000-8000-000000000002";
const CAIO = "e5000000-3333-4000-8000-000000000003";
const CONVERSA_ANA = "e5000000-4444-4000-8000-000000000001";

const BASELINE = readFileSync(join(process.cwd(), "supabase", "baseline.sql"), "utf8");
const INICIO = "-- ---- anonimização alcança o rastro do turno da IA (migration 9941) ----";
const FIM = "-- ---- fim: anonimização alcança o rastro do turno da IA (migration 9941) ----";

function blocoDoBaseline(): string {
  const i = BASELINE.lastIndexOf(INICIO);
  const f = BASELINE.indexOf(FIM, i);
  if (i < 0 || f < 0) throw new Error("bloco da 9941 não encontrado no baseline");
  return BASELINE.slice(i, f + FIM.length);
}

const FERRAMENTAS =
  '[{"nome":"buscar_pedido","estado":"falhou","erro":"pedido de Ana Souza não achado","duracao_ms":3},' +
  '{"nome":"responder","estado":"ok","erro":null,"duracao_ms":1}]';

function rastro(previewRunId: string, contato: string | null, conversa: string | null): void {
  sql(`
    insert into public.agent_turn_traces
      (organization_id, preview_run_id, is_dry_run, status, error_message, contact_id, conversation_id, ferramentas, tokens_in)
    values ('${ORG}', '${previewRunId}', true, 'failed', 'o cliente escreveu: meu CPF é 123',
            ${contato ? `'${contato}'` : "null"}, ${conversa ? `'${conversa}'` : "null"},
            '${FERRAMENTAS}'::jsonb, 42);
  `);
}

function linha(previewRunId: string): string {
  return lastLine(
    sql(`select coalesce(error_message, '<null>') || ' | ' ||
                (select string_agg(f->>'nome' || ':' || (f->>'estado') || ':' || coalesce(f->>'erro', '<null>'), ',' order by o)
                   from jsonb_array_elements(ferramentas) with ordinality as x(f, o)) || ' | ' || tokens_in
           from public.agent_turn_traces where preview_run_id = '${previewRunId}';`),
  );
}

function anonimizar(contato: string): void {
  sql(`update public.contacts set name = null, display_name = 'Contato Anonimizado #9941',
         is_anonymized = true, anonymized_at = now(), updated_at = now()
       where id = '${contato}';`);
}

const INTACTA =
  "o cliente escreveu: meu CPF é 123 | buscar_pedido:falhou:pedido de Ana Souza não achado,responder:ok:<null> | 42";
const REDIGIDA = "<null> | buscar_pedido:falhou:<null>,responder:ok:<null> | 42";

beforeAll(() => {
  sql(`
    insert into public.organizations(id, slug, legal_name, display_name)
      values ('${ORG}', 'l5-org', 'Org L5', 'Org L5');
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${SESSAO}', '${ORG}', 'l5-${SESSAO}', '\\x00'::bytea);
    insert into public.contacts (id, organization_id, name) values
      ('${ANA}', '${ORG}', 'Ana Souza'), ('${BETO}', '${ORG}', 'Beto Lima'), ('${CAIO}', '${ORG}', 'Caio Reis');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${CONVERSA_ANA}', '${ORG}', '${ANA}', '${SESSAO}', 'open');
  `);
  rastro("l5-ana-contato", ANA, null);
  rastro("l5-ana-conversa", null, CONVERSA_ANA);
  rastro("l5-beto", BETO, null);
  rastro("l5-caio", CAIO, null);
}, 60_000);

describe("anonimizar o contato apaga o texto livre do rastro da IA", () => {
  it("edição comum do contato não mexe no rastro", () => {
    sql(`update public.contacts set display_name = 'Ana S.', updated_at = now() where id = '${ANA}';`);
    expect(linha("l5-ana-contato")).toBe(INTACTA);
  });

  it("o rastro pelo contato e o rastro pela conversa dele perdem o texto, e o resto fica", () => {
    anonimizar(ANA);
    expect(linha("l5-ana-contato")).toBe(REDIGIDA);
    expect(linha("l5-ana-conversa")).toBe(REDIGIDA);
  });

  it("o rastro de outro contato da mesma empresa segue intacto", () => {
    expect(linha("l5-beto")).toBe(INTACTA);
  });

  it("nenhuma linha some: o rastro continua contando o turno", () => {
    expect(
      lastLine(sql(`select count(*) from public.agent_turn_traces where organization_id = '${ORG}';`)),
    ).toBe("4");
  });

  it("a cura alcança o contato que já estava anonimizado antes do gatilho", () => {
    // Simula o contato anonimizado antes da 9941: o gatilho fica fora da jogada.
    sql(`alter table public.contacts disable trigger trg_redigir_tracos_ao_anonimizar;`);
    anonimizar(CAIO);
    sql(`alter table public.contacts enable trigger trg_redigir_tracos_ao_anonimizar;`);
    expect(linha("l5-caio")).toBe(INTACTA);

    sql(blocoDoBaseline());
    expect(linha("l5-caio")).toBe(REDIGIDA);
    expect(linha("l5-beto")).toBe(INTACTA);
  });

  it("reaplicar o bloco não estraga nada", () => {
    sql(blocoDoBaseline());
    expect(linha("l5-ana-contato")).toBe(REDIGIDA);
    expect(linha("l5-beto")).toBe(INTACTA);
  });

  it("a função do gatilho não é chamável pela sessão nem pela chave pública", () => {
    expect(
      lastLine(
        sql(`select has_function_privilege('authenticated', 'public.fn_redigir_tracos_do_contato_anonimizado()', 'execute')
                 or has_function_privilege('anon', 'public.fn_redigir_tracos_do_contato_anonimizado()', 'execute');`),
      ),
    ).toBe("f");
  });
});
