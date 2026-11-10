import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * ENCERRAR AS SESSÕES DE UMA CONTA (migration 9951), no banco.
 *
 * O uso de um código de recuperação remove os fatores de segundo passo da
 * conta e chama `fn_encerrar_sessoes_do_usuario` para derrubar as sessões que
 * já estavam abertas. Aqui se prova o que o banco entrega: a função apaga as
 * sessões da pessoa e só as dela, nenhum papel do PostgREST além do
 * `service_role` a executa, e o bloco do baseline reaplica sem erro.
 */

const id = (n: number) => `f8000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const DONA = id(1);
const OUTRA = id(2);
const S1 = id(11);
const S2 = id(12);
const S_OUTRA = id(13);

const RAIZ = join(__dirname, "..", "..");
const ABRE = "-- ---- encerrar as sessões de uma conta (migration 9951) ----";
const FECHA = "-- ---- fim: encerrar as sessões de uma conta (migration 9951) ----";

function bloco(texto: string): string {
  const i = texto.lastIndexOf(ABRE);
  const f = texto.indexOf(FECHA, i);
  if (i < 0 || f < 0) throw new Error("bloco da migration 9951 não encontrado");
  return texto.slice(i, f + FECHA.length);
}

const BASELINE = readFileSync(join(RAIZ, "supabase/baseline.sql"), "utf8");
const MIGRATION = readFileSync(
  join(RAIZ, "supabase/migrations/20261109210000_9951_encerrar_sessoes_do_usuario.sql"),
  "utf8",
);

function semear(): void {
  sql(`
    insert into auth.users (id, email) values
      ('${DONA}', 'lote2-acesso-dona@example.com'),
      ('${OUTRA}', 'lote2-acesso-outra@example.com')
    on conflict do nothing;
    insert into auth.sessions (id, user_id, aal) values
      ('${S1}', '${DONA}', 'aal1'),
      ('${S2}', '${DONA}', 'aal2'),
      ('${S_OUTRA}', '${OUTRA}', 'aal1')
    on conflict do nothing;
  `);
}

beforeAll(() => semear());

afterAll(() => {
  sql(`
    delete from auth.sessions where user_id in ('${DONA}', '${OUTRA}');
    delete from auth.users where id in ('${DONA}', '${OUTRA}');
  `);
});

describe("fn_encerrar_sessoes_do_usuario", () => {
  it("o bloco do baseline é o mesmo da migration", () => {
    expect(bloco(BASELINE)).toBe(bloco(MIGRATION));
  });

  it("apaga as sessões da pessoa, devolve quantas, e não toca nas de outra conta", () => {
    semear();
    const n = sql(`select public.fn_encerrar_sessoes_do_usuario('${DONA}');`);
    expect(n).toBe("2");
    expect(sql(`select count(*) from auth.sessions where user_id = '${DONA}';`)).toBe("0");
    expect(sql(`select count(*) from auth.sessions where user_id = '${OUTRA}';`)).toBe("1");
    // Sem sessão para encerrar, devolve zero; com id nulo, também.
    expect(sql(`select public.fn_encerrar_sessoes_do_usuario('${DONA}');`)).toBe("0");
    expect(sql(`select public.fn_encerrar_sessoes_do_usuario(null);`)).toBe("0");
  });

  it("só o service_role executa: anon, authenticated e PUBLIC não", () => {
    const linha = sql(`
      select string_agg(r || '=' || has_function_privilege(r, 'public.fn_encerrar_sessoes_do_usuario(uuid)', 'execute')::text, ',' order by r)
        from unnest(array['anon', 'authenticated', 'service_role']) as r;
    `);
    expect(linha).toBe("anon=false,authenticated=false,service_role=true");
    const publico = sql(`
      select count(*) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       where p.oid = 'public.fn_encerrar_sessoes_do_usuario(uuid)'::regprocedure
         and a.grantee = 0 and a.privilege_type = 'EXECUTE';
    `);
    expect(publico).toBe("0");
  });

  it("um usuário logado não derruba as sessões de outra pessoa", () => {
    semear();
    expect(() =>
      sql(`
        set role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${OUTRA}"}', false);
        select public.fn_encerrar_sessoes_do_usuario('${DONA}');
      `),
    ).toThrow(/permission denied/);
    expect(sql(`select count(*) from auth.sessions where user_id = '${DONA}';`)).toBe("2");
  });

  it("o bloco reaplica sem erro e sem mudar as permissões", () => {
    sql(bloco(BASELINE));
    const linha = sql(`
      select has_function_privilege('anon', 'public.fn_encerrar_sessoes_do_usuario(uuid)', 'execute')::text
          || ',' || has_function_privilege('authenticated', 'public.fn_encerrar_sessoes_do_usuario(uuid)', 'execute')::text;
    `);
    expect(linha).toBe("false,false");
  });
});
