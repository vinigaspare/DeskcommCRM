import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { countAs, lastLine, sql, writeCountAs } from "./gov-helpers";

/**
 * QUATRO PENDÊNCIAS DA AUDITORIA DE 04/11/2026 (migration 9940).
 *
 * 1. A agência só copia como modelo a empresa em que quem cria tem vínculo ativo.
 * 2. Remover a agência revoga os tokens de integração e os convites pendentes que as
 *    pessoas dela criaram, e não toca nos do dono.
 * 3. A sessão não lê o texto cifrado de `external_db_connections`, `voip_trunk_settings`
 *    e `organizations.mcp_externo_chave_*`, nem grava o de `ai_provider_credentials`.
 *    As outras colunas seguem legíveis, inclusive as que vierem depois.
 * 4. O rastro do turno da IA é lido só por gerente para cima, e cada gerente só o da
 *    própria empresa.
 *
 * Cada recusa traz ao lado o caminho legítimo aberto.
 */
const AGENCIA = "e4000000-0000-4000-8000-000000000001";
const EMPRESA_A = "e4000000-0000-4000-8000-000000000002";
const EMPRESA_B = "e4000000-0000-4000-8000-000000000003";
const EMPRESA_C = "e4000000-0000-4000-8000-000000000004";
const CHEFE = "e4000000-1111-4000-8000-000000000001";
const COLEGA = "e4000000-1111-4000-8000-000000000002";
const DONO_A = "e4000000-1111-4000-8000-000000000003";
const DONO_C = "e4000000-1111-4000-8000-000000000004";
const GERENTE_B = "e4000000-1111-4000-8000-000000000005";
const ATENDENTE_A = "e4000000-1111-4000-8000-000000000006";
const GERENTE_A = "e4000000-1111-4000-8000-000000000007";

const BASELINE = readFileSync(join(process.cwd(), "supabase", "baseline.sql"), "utf8");
const INICIO_DO_BLOCO =
  "-- ---- pendências da auditoria: segredos e rastro da IA (migration 9940) ----";
const FIM_DO_BLOCO = "-- ---- fim: pendências da auditoria, segredos e rastro (migration 9940) ----";

function blocoDoBaseline(): string {
  const i = BASELINE.lastIndexOf(INICIO_DO_BLOCO);
  const f = BASELINE.indexOf(FIM_DO_BLOCO, i);
  if (i < 0 || f < 0) throw new Error("bloco da 9940 não encontrado no baseline");
  return BASELINE.slice(i, f + FIM_DO_BLOCO.length);
}

function erroDe(acao: () => unknown): string {
  try {
    return `passou: ${String(acao())}`;
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

function comoServico(script: string): string {
  return lastLine(sql(`set role service_role; ${script}`));
}

function criarEmpresa(ator: string, modelo: string): string {
  const slug = `l4-${Math.random().toString(36).slice(2, 10)}`;
  return comoServico(
    `select public.fn_agencia_criar_empresa('${ator}', '${AGENCIA}', '${modelo}',
       '{"display_name":"Nova ${slug}","slug":"${slug}"}'::jsonb)->>'id';`,
  );
}

function leComo(papel: "authenticated" | "anon", userId: string | null, consulta: string): string {
  const claims = userId ? `{"sub":"${userId}","aal":"aal1"}` : "{}";
  return lastLine(
    sql(`set role ${papel};
         select set_config('request.jwt.claims', '${claims}', false);
         ${consulta}`),
  );
}

beforeAll(() => {
  sql(`
    insert into auth.users(id, email) values
      ('${CHEFE}', 'l4-chefe@invariant.test'), ('${COLEGA}', 'l4-colega@invariant.test'),
      ('${DONO_A}', 'l4-dono-a@invariant.test'), ('${DONO_C}', 'l4-dono-c@invariant.test'),
      ('${GERENTE_B}', 'l4-gerente-b@invariant.test'), ('${ATENDENTE_A}', 'l4-atendente-a@invariant.test'),
      ('${GERENTE_A}', 'l4-gerente-a@invariant.test');
    insert into public.organizations(id, slug, legal_name, display_name, e_agencia) values
      ('${AGENCIA}', 'l4-agencia', 'Agência', 'Agência', true),
      ('${EMPRESA_A}', 'l4-empresa-a', 'Empresa A', 'Empresa A', false),
      ('${EMPRESA_B}', 'l4-empresa-b', 'Empresa B', 'Empresa B', false),
      ('${EMPRESA_C}', 'l4-empresa-c', 'Empresa C', 'Empresa C', false);
    insert into public.agencia_empresas(agencia_id, organization_id) values
      ('${AGENCIA}', '${EMPRESA_A}'), ('${AGENCIA}', '${EMPRESA_B}'), ('${AGENCIA}', '${EMPRESA_C}');
    insert into public.user_organizations(user_id, organization_id, role, accepted_at, via_agencia) values
      ('${CHEFE}', '${AGENCIA}', 'admin', now(), false),
      ('${COLEGA}', '${AGENCIA}', 'admin', now(), false),
      ('${CHEFE}', '${EMPRESA_A}', 'admin', now(), true),
      ('${CHEFE}', '${EMPRESA_C}', 'admin', now(), true),
      ('${DONO_A}', '${EMPRESA_A}', 'admin', now(), false),
      ('${GERENTE_A}', '${EMPRESA_A}', 'manager', now(), false),
      ('${ATENDENTE_A}', '${EMPRESA_A}', 'agent', now(), false),
      ('${GERENTE_B}', '${EMPRESA_B}', 'manager', now(), false),
      ('${DONO_C}', '${EMPRESA_C}', 'admin', now(), false);
  `);
}, 60_000);

describe("o modelo da agência exige vínculo ativo de quem cria", () => {
  it("com vínculo ativo na empresa do cliente, copia", () => {
    expect(criarEmpresa(CHEFE, EMPRESA_A)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a própria agência segue valendo como modelo", () => {
    expect(criarEmpresa(COLEGA, AGENCIA)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("colega da agência que nunca entrou na empresa do cliente não a copia", () => {
    const antes = sql("select count(*) from public.organizations;");
    expect(erroDe(() => criarEmpresa(COLEGA, EMPRESA_B))).toContain("modelo_sem_acesso");
    expect(sql("select count(*) from public.organizations;")).toBe(antes);
  });

  it("revogado pelo dono, deixa de copiar a empresa dele", () => {
    sql(`update public.user_organizations set revoked_at = now(), updated_at = now()
          where user_id = '${CHEFE}' and organization_id = '${EMPRESA_A}';`);
    expect(erroDe(() => criarEmpresa(CHEFE, EMPRESA_A))).toContain("modelo_sem_acesso");
    expect(criarEmpresa(CHEFE, AGENCIA)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("empresa fora da agência continua recusada pelo motivo antigo", () => {
    sql(`insert into public.organizations(id, slug, legal_name, display_name)
           values ('e4000000-0000-4000-8000-0000000000ff', 'l4-de-fora', 'Fora', 'Fora') on conflict do nothing;`);
    expect(erroDe(() => criarEmpresa(CHEFE, "e4000000-0000-4000-8000-0000000000ff"))).toContain(
      "modelo_invalido",
    );
  });
});

describe("remover a agência revoga o que as pessoas dela criaram", () => {
  const TOKEN_AGENCIA = "e4000000-3333-4000-8000-000000000001";
  const TOKEN_DONO = "e4000000-3333-4000-8000-000000000002";
  const CONVITE_AGENCIA = "e4000000-4444-4000-8000-000000000001";
  const CONVITE_DONO = "e4000000-4444-4000-8000-000000000002";
  const CONVITE_ACEITO = "e4000000-4444-4000-8000-000000000003";

  beforeAll(() => {
    sql(`
      insert into public.api_tokens(id, organization_id, created_by, name, prefix, token_hash, scopes) values
        ('${TOKEN_AGENCIA}', '${EMPRESA_C}', '${CHEFE}', 'da agência', 'dsk_l4a', '\\x01', '["role:admin"]'),
        ('${TOKEN_DONO}', '${EMPRESA_C}', '${DONO_C}', 'do dono', 'dsk_l4d', '\\x02', '["role:admin"]');
      insert into public.team_invites(id, organization_id, email, role, expires_at, invited_by, accepted_at) values
        ('${CONVITE_AGENCIA}', '${EMPRESA_C}', 'l4-convidado-agencia@invariant.test', 'admin', now() + interval '1 day', '${CHEFE}', null),
        ('${CONVITE_DONO}', '${EMPRESA_C}', 'l4-convidado-dono@invariant.test', 'agent', now() + interval '1 day', '${DONO_C}', null),
        ('${CONVITE_ACEITO}', '${EMPRESA_C}', 'l4-aceito@invariant.test', 'agent', now() + interval '1 day', '${CHEFE}', now());
    `);
  });

  it("o retorno conta vínculos, tokens e convites, e só o que é da agência cai", () => {
    const r = JSON.parse(
      comoServico(`select public.fn_empresa_remover_agencia('${DONO_C}', '${EMPRESA_C}')::text;`),
    ) as Record<string, unknown>;
    expect(r).toMatchObject({
      agencia_id: AGENCIA,
      vinculos_encerrados: 1,
      tokens_revogados: 1,
      convites_revogados: 1,
    });

    const estado = (tabela: string, id: string) =>
      lastLine(
        sql(
          `select (revoked_at is not null) || '|' || coalesce(revoked_by::text, '-') from public.${tabela} where id = '${id}';`,
        ),
      );
    expect(estado("api_tokens", TOKEN_AGENCIA)).toBe(`true|${DONO_C}`);
    expect(estado("api_tokens", TOKEN_DONO)).toBe("false|-");
    expect(estado("team_invites", CONVITE_AGENCIA)).toBe(`true|${DONO_C}`);
    expect(estado("team_invites", CONVITE_DONO)).toBe("false|-");
    expect(estado("team_invites", CONVITE_ACEITO)).toBe("false|-");
  });

  it("chamar de novo não revoga mais nada", () => {
    const r = JSON.parse(
      comoServico(`select public.fn_empresa_remover_agencia('${DONO_C}', '${EMPRESA_C}')::text;`),
    ) as Record<string, unknown>;
    expect(r).toMatchObject({
      agencia_id: null,
      vinculos_encerrados: 0,
      tokens_revogados: 0,
      convites_revogados: 0,
    });
  });

  it("quem é da agência continua sem poder remover", () => {
    expect(
      erroDe(() =>
        comoServico(`select public.fn_empresa_remover_agencia('${CHEFE}', '${EMPRESA_A}')::text;`),
      ),
    ).toContain("dono_required");
  });
});

describe("o texto cifrado fica fora do alcance da sessão", () => {
  const SEGREDOS: Record<string, string[]> = {
    external_db_connections: ["password_encrypted", "password_iv", "password_tag"],
    voip_trunk_settings: ["password_encrypted", "password_iv", "password_tag"],
    organizations: ["mcp_externo_chave_encrypted", "mcp_externo_chave_iv", "mcp_externo_chave_tag"],
  };

  beforeAll(() => {
    sql(`
      insert into public.external_db_connections(organization_id, label, host, database_name, username,
        password_encrypted, password_iv, password_tag)
        values ('${EMPRESA_A}', 'banco fictício', 'db.invalid', 'loja', 'leitor', '\\x01', '\\x02', '\\x03');
      insert into public.voip_trunk_settings(organization_id, host, username, password_encrypted, password_iv,
        password_tag, password_last4, endpoint_name)
        values ('${EMPRESA_A}', 'sip.invalid', 'ramal', '\\x01', '\\x02', '\\x03', '0000', 'trunk-l4');
      update public.organizations set mcp_externo_chave_encrypted = 'x', mcp_externo_chave_iv = 'y',
        mcp_externo_chave_tag = 'z' where id = '${EMPRESA_A}';
      insert into public.ai_provider_credentials(organization_id, provider, label, api_key_encrypted, api_key_iv,
        api_key_tag, api_key_last4, base_url)
        values ('${EMPRESA_A}', 'custom', 'própria', '\\x01', '\\x02', '\\x03', '0000', 'https://llm.invalid');
    `);
  });

  it.each(Object.entries(SEGREDOS))(
    "%s: admin não lê o cifrado, e lê o resto",
    (tabela, colunas) => {
      const filtro = tabela === "organizations" ? "id" : "organization_id";
      for (const coluna of colunas) {
        expect(
          erroDe(() =>
            leComo(
              "authenticated",
              DONO_A,
              `select ${coluna} from public.${tabela} where ${filtro} = '${EMPRESA_A}';`,
            ),
          ),
        ).toContain("permission denied");
      }
      expect(
        countAs(DONO_A, `select count(*) from public.${tabela} where ${filtro} = '${EMPRESA_A}';`),
      ).toBe(1);
    },
  );

  it.each(Object.entries(SEGREDOS))(
    "%s: toda coluna que não é do segredo segue legível",
    (tabela, colunas) => {
      const negadas = sql(
        `select string_agg(attname, ',' order by attname) from pg_attribute
        where attrelid = 'public.${tabela}'::regclass and attnum > 0 and not attisdropped
          and not has_column_privilege('authenticated', attrelid, attnum, 'select');`,
      );
      expect(negadas).toBe([...colunas].sort().join(","));
    },
  );

  it("as telas que leem pela sessão seguem respondendo", () => {
    expect(
      countAs(
        DONO_A,
        `select count(*) from public.external_db_connections_safe where organization_id = '${EMPRESA_A}';`,
      ),
    ).toBe(1);
    expect(
      countAs(
        DONO_A,
        `select count(*) from public.voip_trunk_settings_safe where organization_id = '${EMPRESA_A}';`,
      ),
    ).toBe(1);
    expect(
      leComo(
        "authenticated",
        DONO_A,
        `select endpoint_name || '|' || is_active from public.voip_trunk_settings where organization_id = '${EMPRESA_A}';`,
      ),
    ).toBe("trunk-l4|true");
  });

  it("anon segue sem ler organizations", () => {
    expect(
      erroDe(() =>
        leComo("anon", null, `select display_name from public.organizations where id = '${EMPRESA_A}';`),
      ),
    ).toContain("permission denied");
  });

  it("admin não grava texto cifrado na própria credencial de IA, e ainda renomeia", () => {
    expect(
      erroDe(() =>
        writeCountAs(
          DONO_A,
          `update public.ai_provider_credentials set api_key_encrypted = '\\x09' where organization_id = '${EMPRESA_A}'`,
        ),
      ),
    ).toContain("permission denied");
    expect(
      writeCountAs(
        DONO_A,
        `update public.ai_provider_credentials set label = 'renomeada' where organization_id = '${EMPRESA_A}'`,
      ),
    ).toBe(1);
  });

  it("reaplicar o bloco do baseline duas vezes não muda o recorte", () => {
    sql(blocoDoBaseline());
    sql(blocoDoBaseline());
    for (const [tabela, colunas] of Object.entries(SEGREDOS)) {
      const negadas = sql(
        `select string_agg(attname, ',' order by attname) from pg_attribute
          where attrelid = 'public.${tabela}'::regclass and attnum > 0 and not attisdropped
            and not has_column_privilege('authenticated', attrelid, attnum, 'select');`,
      );
      expect(negadas).toBe([...colunas].sort().join(","));
    }
  });

  it("coluna nova entra no recorte na aplicação seguinte, sem quebrar a tela", () => {
    sql(`alter table public.voip_trunk_settings add column if not exists l4_coluna_nova text;`);
    expect(
      erroDe(() =>
        leComo(
          "authenticated",
          DONO_A,
          `select l4_coluna_nova from public.voip_trunk_settings limit 1;`,
        ),
      ),
    ).toContain("permission denied");
    sql(blocoDoBaseline());
    expect(
      erroDe(() =>
        leComo(
          "authenticated",
          DONO_A,
          `select l4_coluna_nova from public.voip_trunk_settings limit 1;`,
        ),
      ),
    ).not.toContain("permission denied");
    sql(`alter table public.voip_trunk_settings drop column l4_coluna_nova;`);
  });
});

describe("o rastro do turno da IA é de gerente para cima, cada um na sua empresa", () => {
  beforeAll(() => {
    sql(`
      insert into public.agent_turn_traces(organization_id, preview_run_id, is_dry_run, status, error_message) values
        ('${EMPRESA_A}', 'l4-a', true, 'failed', 'erro fictício de A'),
        ('${EMPRESA_B}', 'l4-b', true, 'failed', 'erro fictício de B');
    `);
  });

  it("gerente lê o da própria empresa e não o da outra", () => {
    expect(
      countAs(
        GERENTE_A,
        `select count(*) from public.agent_turn_traces where organization_id = '${EMPRESA_A}';`,
      ),
    ).toBe(1);
    expect(
      countAs(
        GERENTE_A,
        `select count(*) from public.agent_turn_traces where organization_id = '${EMPRESA_B}';`,
      ),
    ).toBe(0);
    expect(
      countAs(
        GERENTE_B,
        `select count(*) from public.agent_turn_traces where organization_id = '${EMPRESA_B}';`,
      ),
    ).toBe(1);
    expect(
      countAs(
        GERENTE_B,
        `select count(*) from public.agent_turn_traces where organization_id = '${EMPRESA_A}';`,
      ),
    ).toBe(0);
  });

  it("atendente da mesma empresa não lê", () => {
    expect(
      countAs(
        ATENDENTE_A,
        `select count(*) from public.agent_turn_traces where organization_id = '${EMPRESA_A}';`,
      ),
    ).toBe(0);
  });
});
