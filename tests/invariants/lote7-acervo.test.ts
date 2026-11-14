import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { GOV_CONV_UNASSIGNED, GOV_ORG, lastLine, seedGov, sql } from "./gov-helpers";

/**
 * LOTE 7: TRECHO DE CONVERSA SÓ ENTRA NO ACERVO DEPOIS DA REVISÃO (migration 9974).
 *
 * O anonimizador não reconhece todo nome, e o acervo da empresa é lido pela IA
 * ao atender OUTROS clientes. O que este arquivo prova, contra o Postgres do
 * baseline:
 *
 *  1. a busca da IA (`fn_buscar_trechos_das_fontes` e o legado
 *     `retrieve_top_k_chunks`) não devolve trecho pendente; devolve o aprovado;
 *  2. material inserido sem dizer nada nasce aprovado (o caminho da equipe);
 *  3. aprovar torna o trecho visível para a busca; decidir duas vezes não faz
 *     nada;
 *  4. descartar apaga o trecho e guarda o hash dele na conversa, uma vez só;
 *  5. trecho de outra organização é a mesma resposta que trecho inexistente;
 *  6. só a chave de serviço executa a decisão;
 *  7. instalação existente: a migration torna pendente o trecho de conversa que
 *     já estava indexado, deixa o resto aprovado, e reaplicar não desfaz
 *     aprovação dada depois.
 *
 * ─── SABOTAGEM (linhas para reverter: migration 9974 e apêndice no baseline) ─
 * - Tirar `c.review_status = 'approved'` de `fn_buscar_trechos_das_fontes`: cai 1.
 * - Tirar o mesmo filtro de `retrieve_top_k_chunks`: cai 1 (legado).
 * - Tirar o `if not exists` do bloco da coluna (backfill sempre): cai 7.
 */

const VETOR = `(select array_fill(0.1::real, array[1536])::vector)`;
const MODELO = "text-embedding-3-small";

const FONTE_CONVERSAS = "fb730000-3333-4000-8000-000000000001";
const VERSAO_CONVERSAS = "fb730000-2222-4000-8000-000000000001";
const FONTE_DOC = "fb730000-3333-4000-8000-000000000002";
const VERSAO_DOC = "fb730000-2222-4000-8000-000000000002";
const TRECHO_P1 = "fb730000-5555-4000-8000-000000000001";
const TRECHO_P2 = "fb730000-5555-4000-8000-000000000002";
const TRECHO_DOC = "fb730000-5555-4000-8000-000000000003";

const OUTRA_ORG = "fb730000-0000-4000-8000-000000000009";
const OUTRA_FONTE = "fb730000-3333-4000-8000-000000000009";
const OUTRA_VERSAO = "fb730000-2222-4000-8000-000000000009";
const TRECHO_OUTRA = "fb730000-5555-4000-8000-000000000009";

function linhas(saida: string): string[] {
  return saida
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function buscaDasFontes(): string[] {
  return linhas(
    sql(
      `select content from public.fn_buscar_trechos_das_fontes('${GOV_ORG}', array['${FONTE_CONVERSAS}','${FONTE_DOC}']::uuid[], ${VETOR}, 10, -1, '${MODELO}') order by content;`,
    ),
  );
}

function buscaLegada(): string[] {
  return linhas(
    sql(
      `select content from public.retrieve_top_k_chunks('${GOV_ORG}', '${VERSAO_CONVERSAS}', ${VETOR}, 10, -1) order by content;`,
    ),
  );
}

function decidir(org: string, trecho: string, decisao: string): string {
  return lastLine(
    sql(
      `select coalesce(public.fn_acervo_decidir_trecho('${org}', '${trecho}', '${decisao}')::text, 'null');`,
    ),
  );
}

function valor(consulta: string): string {
  return lastLine(sql(consulta));
}

function erro(fn: () => unknown): string {
  try {
    fn();
    return "";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

const trechoDeConversa = (
  id: string,
  org: string,
  fonte: string,
  versao: string,
  pos: number,
  texto: string,
  hash: string,
  status: string,
) =>
  `('${id}', '${org}', '${fonte}', '${versao}', ${pos}, '${texto}', '${hash}', 8, ${VETOR},
    jsonb_build_object('source_type', 'conversas', 'conversation_id', '${GOV_CONV_UNASSIGNED}'), '${status}')`;

beforeAll(() => {
  seedGov();
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${OUTRA_ORG}', 'lote7-acervo-org', 'Lote 7 acervo org', 'Lote 7 acervo')
      on conflict do nothing;
    insert into public.ai_knowledge_sources (id, organization_id, agent_id, source_type, name, status, is_active)
      values ('${FONTE_CONVERSAS}', '${GOV_ORG}', null, 'conversas', 'Conversas anteriores', 'ready', true),
             ('${FONTE_DOC}', '${GOV_ORG}', null, 'documento', 'Política de troca', 'ready', true),
             ('${OUTRA_FONTE}', '${OUTRA_ORG}', null, 'conversas', 'Conversas da outra', 'ready', true);
    insert into public.ai_knowledge_versions
      (id, organization_id, agent_id, knowledge_source_id, version_number, status, is_active, embedding_model)
      values ('${VERSAO_CONVERSAS}', '${GOV_ORG}', null, '${FONTE_CONVERSAS}', 1, 'ready', true, '${MODELO}'),
             ('${VERSAO_DOC}', '${GOV_ORG}', null, '${FONTE_DOC}', 1, 'ready', true, '${MODELO}'),
             ('${OUTRA_VERSAO}', '${OUTRA_ORG}', null, '${OUTRA_FONTE}', 1, 'ready', true, '${MODELO}');
    update public.ai_knowledge_sources set active_kb_version_id = '${VERSAO_CONVERSAS}' where id = '${FONTE_CONVERSAS}';
    update public.ai_knowledge_sources set active_kb_version_id = '${VERSAO_DOC}' where id = '${FONTE_DOC}';
    update public.ai_knowledge_sources set active_kb_version_id = '${OUTRA_VERSAO}' where id = '${OUTRA_FONTE}';
    insert into public.ai_chunks
      (id, organization_id, knowledge_source_id, kb_version_id, position, content, content_hash, token_count, embedding, metadata, review_status)
      values
        ${trechoDeConversa(TRECHO_P1, GOV_ORG, FONTE_CONVERSAS, VERSAO_CONVERSAS, 0, "trecho pendente um", "h-fb73-p1", "pending")},
        ${trechoDeConversa(TRECHO_P2, GOV_ORG, FONTE_CONVERSAS, VERSAO_CONVERSAS, 1, "trecho pendente dois", "h-fb73-p2", "pending")},
        ${trechoDeConversa(TRECHO_OUTRA, OUTRA_ORG, OUTRA_FONTE, OUTRA_VERSAO, 0, "trecho pendente da outra", "h-fb73-outra", "pending")};
    -- O caminho da equipe: o indexador não diz nada sobre revisão.
    insert into public.ai_chunks
      (id, organization_id, knowledge_source_id, kb_version_id, position, content, content_hash, token_count, embedding, metadata)
      values ('${TRECHO_DOC}', '${GOV_ORG}', '${FONTE_DOC}', '${VERSAO_DOC}', 0, 'trecho da política', 'h-fb73-doc', 8, ${VETOR},
              jsonb_build_object('source_type', 'documento'));
  `);
});

describe("a busca da IA só lê o aprovado", () => {
  it("material enviado pela equipe nasce aprovado", () => {
    expect(valor(`select review_status from public.ai_chunks where id = '${TRECHO_DOC}';`)).toBe(
      "approved",
    );
  });

  it("pendente não sai na busca por fonte nem no caminho legado", () => {
    expect(buscaDasFontes()).toEqual(["trecho da política"]);
    expect(buscaLegada()).toEqual([]);
  });
});

describe("aprovar e descartar", () => {
  it("aprovar põe o trecho na busca; decidir de novo não faz nada", () => {
    const r = decidir(GOV_ORG, TRECHO_P1, "aprovar");
    expect(JSON.parse(r)).toMatchObject({
      decisao: "aprovar",
      conversation_id: GOV_CONV_UNASSIGNED,
      knowledge_source_id: FONTE_CONVERSAS,
    });
    expect(buscaDasFontes()).toEqual(["trecho da política", "trecho pendente um"]);
    expect(buscaLegada()).toEqual(["trecho pendente um"]);
    expect(decidir(GOV_ORG, TRECHO_P1, "aprovar")).toBe("null");
    expect(decidir(GOV_ORG, TRECHO_P1, "descartar")).toBe("null");
    expect(valor(`select count(*) from public.ai_chunks where id = '${TRECHO_P1}';`)).toBe("1");
  });

  it("descartar apaga o trecho e guarda o hash na conversa, uma vez só", () => {
    expect(JSON.parse(decidir(GOV_ORG, TRECHO_P2, "descartar"))).toMatchObject({
      decisao: "descartar",
    });
    expect(valor(`select count(*) from public.ai_chunks where id = '${TRECHO_P2}';`)).toBe("0");
    expect(
      valor(
        `select array_to_string(rag_trechos_descartados, ',') from public.conversations where id = '${GOV_CONV_UNASSIGNED}';`,
      ),
    ).toBe("h-fb73-p2");
    expect(decidir(GOV_ORG, TRECHO_P2, "descartar")).toBe("null");
    expect(
      valor(
        `select array_length(rag_trechos_descartados, 1) from public.conversations where id = '${GOV_CONV_UNASSIGNED}';`,
      ),
    ).toBe("1");
  });

  it("trecho de outra organização: mesma resposta de inexistente, e nada muda", () => {
    expect(decidir(GOV_ORG, TRECHO_OUTRA, "aprovar")).toBe("null");
    expect(decidir(GOV_ORG, TRECHO_OUTRA, "descartar")).toBe("null");
    expect(valor(`select review_status from public.ai_chunks where id = '${TRECHO_OUTRA}';`)).toBe(
      "pending",
    );
  });

  it("decisão fora do vocabulário é recusada", () => {
    expect(erro(() => decidir(GOV_ORG, TRECHO_OUTRA, "publicar"))).toContain("decisao_invalida");
  });

  it("só a chave de serviço executa a decisão", () => {
    const pode = (papel: string) =>
      valor(
        `select has_function_privilege('${papel}', 'public.fn_acervo_decidir_trecho(uuid, uuid, text)', 'execute');`,
      );
    expect(pode("anon")).toBe("f");
    expect(pode("authenticated")).toBe("f");
    expect(pode("service_role")).toBe("t");
  });
});

describe("instalação que já tinha conversa no acervo", () => {
  it("a migration torna pendente só o trecho de conversa, e reaplicar não desfaz aprovação", () => {
    const LEGADO_CONVERSA = "fb730000-5555-4000-8000-000000000011";
    const LEGADO_SEM_METADATA = "fb730000-5555-4000-8000-000000000012";
    const LEGADO_DOC = "fb730000-5555-4000-8000-000000000013";
    const migration = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261114100000_9974_trecho_de_conversa_passa_por_revisao.sql",
      ),
      "utf8",
    );

    // O banco como estava antes da 9974: sem a coluna.
    sql(`
      alter table public.ai_chunks drop column review_status;
      insert into public.ai_chunks
        (id, organization_id, knowledge_source_id, kb_version_id, position, content, content_hash, token_count, embedding, metadata)
        values
          ('${LEGADO_CONVERSA}', '${GOV_ORG}', '${FONTE_CONVERSAS}', '${VERSAO_CONVERSAS}', 10, 'conversa antiga', 'h-fb73-l1', 8, ${VETOR},
           jsonb_build_object('source_type', 'conversas', 'conversation_id', '${GOV_CONV_UNASSIGNED}')),
          ('${LEGADO_SEM_METADATA}', '${GOV_ORG}', '${FONTE_CONVERSAS}', '${VERSAO_CONVERSAS}', 11, 'conversa antiga sem metadata', 'h-fb73-l2', 8, ${VETOR},
           '{}'::jsonb),
          ('${LEGADO_DOC}', '${GOV_ORG}', '${FONTE_DOC}', '${VERSAO_DOC}', 10, 'política antiga', 'h-fb73-l3', 8, ${VETOR},
           jsonb_build_object('source_type', 'documento'));
    `);

    expect(erro(() => sql(migration))).toBe("");
    const estado = (id: string) =>
      valor(`select review_status from public.ai_chunks where id = '${id}';`);
    expect(estado(LEGADO_CONVERSA)).toBe("pending");
    expect(estado(LEGADO_SEM_METADATA)).toBe("pending");
    expect(estado(LEGADO_DOC)).toBe("approved");
    expect(estado(TRECHO_DOC)).toBe("approved");
    // Nada foi apagado.
    expect(
      valor(
        `select count(*) from public.ai_chunks where id in ('${LEGADO_CONVERSA}','${LEGADO_SEM_METADATA}','${LEGADO_DOC}');`,
      ),
    ).toBe("3");

    // Aprovado depois da migration continua aprovado quando o update.sh reaplica.
    decidir(GOV_ORG, LEGADO_CONVERSA, "aprovar");
    expect(erro(() => sql(migration))).toBe("");
    expect(estado(LEGADO_CONVERSA)).toBe("approved");
    expect(estado(LEGADO_SEM_METADATA)).toBe("pending");
  });
});
