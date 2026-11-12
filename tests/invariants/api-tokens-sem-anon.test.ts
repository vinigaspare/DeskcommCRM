/**
 * `api_tokens` NÃO É ALCANÇÁVEL PELA ANON KEY (migration 9925).
 *
 * A tabela guarda o hash SHA256 de todo token de integração, de uso e de
 * implantação. O corpo do dump trazia `GRANT ALL ON TABLE api_tokens TO anon`,
 * e a RLS era a única coisa entre a anon key e as linhas: com o grant de pé,
 * qualquer policy de leitura acrescentada sem cuidado abriria a tabela a quem
 * nem está logado.
 *
 * Mede privilégio (o que sobra no dia de uma policy nova) e comportamento
 * (`permission denied`, que distingue "o privilégio não existe" de "a policy
 * devolveu zero linha"). E mede o outro lado: `authenticated` CONTINUA com
 * leitura, criação e a revogação por coluna (9958), porque a tela de Tokens de
 * API (`app/api/v1/settings/api-tokens`) usa o cliente da sessão sob a policy
 * de admin. Revogar dele quebraria a tela com o gate verde.
 *
 * Molde: `tests/invariants/app-da-meta-e-server-side.test.ts`.
 */
import { describe, expect, it } from "vitest";

import { motivoDoErro, sql } from "./psql-transporte";

const TABELA = "api_tokens";

function erroSob(papel: string, comando: string): string | null {
  try {
    sql(`set role ${papel};\n${comando};\nreset role;`);
    return null;
  } catch (err) {
    return motivoDoErro(err);
  }
}

function privilegiosDe(papel: string): string {
  return sql(`
    select coalesce(string_agg(distinct privilege_type, ',' order by privilege_type), 'NENHUM')
      from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name = '${TABELA}'
       and grantee = '${papel}';
  `).trim();
}

describe("api_tokens fechada à anon key", () => {
  it("anon não tem privilégio nenhum na tabela", () => {
    expect(privilegiosDe("anon")).toBe("NENHUM");
  });

  it("anon é recusada por privilégio, não por policy", () => {
    for (const comando of [
      `select id from public.${TABELA} limit 1`,
      `delete from public.${TABELA} where false`,
      `update public.${TABELA} set name = name where false`,
    ]) {
      const erro = erroSob("anon", comando);
      expect(erro, `anon executou "${comando}" SEM erro: a tabela está exposta`).not.toBeNull();
      // "for table": com o grant de pé, a policy chama `fn_role_at_least` e o erro vira
      // "permission denied for function", que um `toContain("permission denied")` aceitaria.
      expect(erro).toContain(`permission denied for table ${TABELA}`);
    }
  });

  it("authenticated mantém o que a tela de Tokens de API usa", () => {
    const privs = privilegiosDe("authenticated").split(",");
    for (const p of ["SELECT", "INSERT"]) expect(privs).toContain(p);
    expect(erroSob("authenticated", `select id from public.${TABELA} limit 1`)).toBeNull();
    // Desde a 9958 a revogação é o único UPDATE da tela, e ele é por coluna: o
    // token não troca de hash, dono nem tipo pela sessão.
    const colunas = sql(`
      select string_agg(c || '=' || has_column_privilege('authenticated', 'public.${TABELA}'::regclass, c, 'update'), ',' order by c)
        from unnest(array['revoked_at', 'revoked_by', 'updated_at', 'token_hash', 'user_id', 'created_by', 'tipo']) as c;
    `).trim();
    expect(colunas).toBe(
      "created_by=false,revoked_at=true,revoked_by=true,tipo=false,token_hash=false,updated_at=true,user_id=false",
    );
  });

  it("service_role continua com tudo (MCP, auth-dual e emissão usam o admin client)", () => {
    const privs = privilegiosDe("service_role").split(",");
    for (const p of ["SELECT", "INSERT", "UPDATE", "DELETE"]) expect(privs).toContain(p);
  });
});
