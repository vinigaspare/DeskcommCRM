/**
 * Lote 6, frente papel-banco (migration 9971), contra Postgres real com o
 * `baseline.sql` aplicado.
 *
 * 1. `fn_mesclar_settings_da_organizacao`: duas escritas simultâneas em chaves
 *    diferentes de `organizations.settings` não se perdem, e a política de
 *    segundo fator (`settings.security`) sobrevive a quem salva outra tela.
 * 2. `fn_teto_de_tokens_ativos`: o token efêmero do agente passa com o teto da
 *    empresa cheio e não ocupa vaga; o token de uso tem teto por pessoa.
 * 3. `fn_atrito_metrics` e `fn_activity_report` recusam janela grande no corpo.
 * 4. O bucket `ai-policy` não tem mais policy de escrita nem de exclusão pela
 *    sessão; a de leitura fica.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PORTA = process.env.TEST_DB_PORT ?? "54329";
const pool = new pg.Pool({
  connectionString: `postgres://postgres:postgres@127.0.0.1:${PORTA}/postgres`,
  max: 6,
});

const ORG = "fb610000-0000-4000-8000-000000000001";
const ORG_TOKENS = "fb610000-0000-4000-8000-000000000002";
const ORG_PESSOAL = "fb610000-0000-4000-8000-000000000003";
const DONO = "fb610000-1111-4000-8000-000000000001";
const VIEWER = "fb610000-1111-4000-8000-000000000002";
const OUTRA_PESSOA = "fb610000-1111-4000-8000-000000000003";

function erroDe(e: unknown): { code?: string; message: string } {
  const err = e as { code?: string; message?: string };
  return { code: err.code, message: err.message ?? String(e) };
}

async function settingsDe(org: string): Promise<Record<string, unknown> | null> {
  const { rows } = await pool.query<{ settings: Record<string, unknown> | null }>(
    `select settings from public.organizations where id = $1`,
    [org],
  );
  return rows[0]?.settings ?? null;
}

/** Chama a mescla como o servidor chama: papel `service_role`. */
async function mesclar(
  cliente: pg.PoolClient | pg.Pool,
  org: string,
  patch: unknown,
  remover: string[] = [],
): Promise<Record<string, unknown> | null> {
  const { rows } = await cliente.query<{ s: Record<string, unknown> | null }>(
    `select public.fn_mesclar_settings_da_organizacao($1::uuid, $2::jsonb, $3::text[]) as s`,
    [org, JSON.stringify(patch), remover],
  );
  return rows[0]!.s;
}

async function emitir(
  org: string,
  opcoes: {
    scopes?: string[];
    tipo?: string;
    userId?: string | null;
    criadoPor?: string;
    expiraEm?: string;
  },
): Promise<{ code?: string; message: string } | null> {
  try {
    await pool.query(
      `insert into public.api_tokens
         (organization_id, created_by, name, prefix, token_hash, scopes, tipo, user_id, expires_at)
       values ($1, $2, 'lote6', 'dsk_l6' || substr(md5(random()::text), 1, 8),
               decode(md5(random()::text), 'hex'), $3::jsonb, $4, $5, $6::timestamptz)`,
      [
        org,
        opcoes.criadoPor ?? DONO,
        JSON.stringify(opcoes.scopes ?? ["mcp:read"]),
        opcoes.tipo ?? "integracao",
        opcoes.userId ?? null,
        opcoes.expiraEm ?? null,
      ],
    );
    return null;
  } catch (e) {
    return erroDe(e);
  }
}

async function vivos(org: string): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(
    `select count(*)::text as n from public.api_tokens
      where organization_id = $1 and revoked_at is null
        and (expires_at is null or expires_at > now())`,
    [org],
  );
  return Number(rows[0]!.n);
}

const EFEMERO = ["mcp:read", "mcp:write", "actor:ai_agent", "agent_run:fb61", "role:ai_operator"];
const daquiA = (segundos: number) => new Date(Date.now() + segundos * 1000).toISOString();

beforeAll(async () => {
  const orgs = [ORG, ORG_TOKENS, ORG_PESSOAL];
  const pessoas = [DONO, VIEWER, OUTRA_PESSOA];
  await pool.query(`delete from public.api_tokens where organization_id = any($1::uuid[])`, [orgs]);
  await pool.query(
    `delete from public.user_organizations where organization_id = any($1::uuid[])`,
    [orgs],
  );
  await pool.query(`delete from public.organizations where id = any($1::uuid[])`, [orgs]);
  await pool.query(`delete from auth.users where id = any($1::uuid[])`, [pessoas]);
  for (const [i, id] of pessoas.entries()) {
    await pool.query(`insert into auth.users (id, email) values ($1, $2)`, [
      id,
      `lote6-papel-${i}@invariant.test`,
    ]);
  }
  await pool.query(
    `insert into public.organizations (id, slug, legal_name, display_name)
     values ($1, 'lote6-papel-a', 'Lote 6 A', 'Lote 6 A'),
            ($2, 'lote6-papel-b', 'Lote 6 B', 'Lote 6 B'),
            ($3, 'lote6-papel-c', 'Lote 6 C', 'Lote 6 C')`,
    orgs,
  );
});

afterAll(async () => {
  await pool.end();
});

describe("mescla atômica de organizations.settings (9971)", () => {
  it("mescla no primeiro nível, preserva o que não veio e remove o que foi pedido", async () => {
    await pool.query(`update public.organizations set settings = $2::jsonb where id = $1`, [
      ORG,
      JSON.stringify({
        security: { mfa_required: true, mfa_required_min_role: "admin" },
        routing: { mode: "manual" },
        sobra: 1,
      }),
    ]);

    const gravado = await mesclar(pool, ORG, { routing: { mode: "round_robin" } }, ["sobra"]);

    expect(gravado).toEqual({
      security: { mfa_required: true, mfa_required_min_role: "admin" },
      routing: { mode: "round_robin" },
    });
    expect(await settingsDe(ORG)).toEqual(gravado);
  });

  it("duas escritas simultâneas em chaves diferentes não se perdem", async () => {
    await pool.query(`update public.organizations set settings = $2::jsonb where id = $1`, [
      ORG,
      JSON.stringify({ security: { mfa_required: false }, routing: { mode: "manual" } }),
    ]);

    const a = await pool.connect();
    const b = await pool.connect();
    try {
      // As duas leram o documento antes de qualquer uma gravar: é o cenário em
      // que a regravação do documento inteiro fazia a segunda apagar a primeira.
      await a.query("begin");
      await b.query("begin");
      await a.query("set local role service_role");
      await b.query("set local role service_role");
      expect(
        (await a.query(`select settings from public.organizations where id = $1`, [ORG])).rows[0]
          .settings,
      ).toEqual({ security: { mfa_required: false }, routing: { mode: "manual" } });
      expect(
        (await b.query(`select settings from public.organizations where id = $1`, [ORG])).rows[0]
          .settings,
      ).toEqual({ security: { mfa_required: false }, routing: { mode: "manual" } });

      // A liga o segundo fator e segura a linha; B salva o roteamento e fica
      // esperando a linha.
      await mesclar(a, ORG, { security: { mfa_required: true, mfa_required_min_role: "admin" } });
      const pendenteB = mesclar(b, ORG, { routing: { mode: "round_robin" } });
      await new Promise((r) => setTimeout(r, 150));
      await a.query("commit");
      await pendenteB;
      await b.query("commit");
    } finally {
      await a.query("rollback").catch(() => undefined);
      await b.query("rollback").catch(() => undefined);
      a.release();
      b.release();
    }

    expect(await settingsDe(ORG)).toEqual({
      security: { mfa_required: true, mfa_required_min_role: "admin" },
      routing: { mode: "round_robin" },
    });
  });

  it("muitas escritas paralelas, cada uma na sua chave, chegam todas", async () => {
    await pool.query(`update public.organizations set settings = '{}'::jsonb where id = $1`, [ORG]);
    const chaves = Array.from({ length: 12 }, (_, i) => `painel_${i}`);
    await Promise.all(chaves.map((k, i) => mesclar(pool, ORG, { [k]: { valor: i } })));
    const final = (await settingsDe(ORG)) ?? {};
    for (const [i, k] of chaves.entries()) expect(final[k]).toEqual({ valor: i });
  });

  it("documento nulo ou que não é objeto conta como vazio", async () => {
    await pool.query(`update public.organizations set settings = '[1,2]'::jsonb where id = $1`, [
      ORG,
    ]);
    expect(await mesclar(pool, ORG, { macros: [] })).toEqual({ macros: [] });
  });

  it("organização inexistente devolve null e não grava nada", async () => {
    expect(await mesclar(pool, "fb610000-0000-4000-8000-0000000000ff", { x: 1 })).toBeNull();
  });

  it("patch que não é objeto é recusado", async () => {
    let erro: { code?: string } | null = null;
    try {
      await mesclar(pool, ORG, [1, 2]);
    } catch (e) {
      erro = erroDe(e);
    }
    expect(erro?.code).toBe("22023");
  });

  it("só o servidor executa: anon e authenticated não, service_role sim", async () => {
    const assinatura = "public.fn_mesclar_settings_da_organizacao(uuid, jsonb, text[])";
    for (const [papel, esperado] of [
      ["anon", false],
      ["authenticated", false],
      ["service_role", true],
    ] as const) {
      const { rows } = await pool.query<{ tem: boolean }>(
        `select has_function_privilege($1, $2, 'execute') as tem`,
        [papel, assinatura],
      );
      expect(rows[0]!.tem, papel).toBe(esperado);
    }
    const { rows } = await pool.query<{ definer: boolean }>(
      `select prosecdef as definer from pg_proc where oid = $1::regprocedure`,
      [assinatura],
    );
    expect(rows[0]!.definer).toBe(true);
  });
});

describe("teto de tokens: efêmero fora da conta e teto por pessoa (9971)", () => {
  let teto = 0;

  beforeAll(async () => {
    const { rows } = await pool.query<{ def: string }>(
      `select prosrc as def from pg_proc
        where proname = 'fn_teto_de_tokens_ativos' and pronamespace = 'public'::regnamespace`,
    );
    teto = Number(/v_teto\s+constant integer :=\s*(\d+)/.exec(rows[0]?.def ?? "")?.[1] ?? 0);
    expect(teto).toBeGreaterThan(0);
  });

  it("com o teto da empresa cheio, o token efêmero do agente ainda nasce", async () => {
    for (let i = 0; i < teto; i++) {
      const erro = await emitir(ORG_TOKENS, {});
      expect(erro, `emissão ${i + 1}: ${erro?.message}`).toBeNull();
    }
    expect((await emitir(ORG_TOKENS, {}))?.code).toBe("PT409");

    const efemero = await emitir(ORG_TOKENS, { scopes: EFEMERO, expiraEm: daquiA(300) });
    expect(efemero, `efêmero recusado: ${efemero?.message}`).toBeNull();
  });

  it("efêmero vivo não ocupa vaga do teto", async () => {
    // Revoga um comum: sobra uma vaga, e os efêmeros vivos não a tomam.
    await pool.query(
      `update public.api_tokens set revoked_at = now()
        where id = (select id from public.api_tokens
                     where organization_id = $1 and revoked_at is null and not scopes ? 'actor:ai_agent'
                     order by created_at limit 1)`,
      [ORG_TOKENS],
    );
    for (let i = 0; i < 5; i++) {
      expect(await emitir(ORG_TOKENS, { scopes: EFEMERO, expiraEm: daquiA(300) })).toBeNull();
    }
    expect(await emitir(ORG_TOKENS, {})).toBeNull();
    expect((await emitir(ORG_TOKENS, {}))?.code).toBe("PT409");
  });

  it("o escopo do agente com validade longa não escapa do teto", async () => {
    const erro = await emitir(ORG_TOKENS, { scopes: EFEMERO, expiraEm: daquiA(3 * 3600) });
    expect(erro?.code).toBe("PT409");
    const semValidade = await emitir(ORG_TOKENS, { scopes: EFEMERO });
    expect(semValidade?.code).toBe("PT409");
  });

  it("o token de uso tem teto de 5 vivos por pessoa, com mensagem própria", async () => {
    for (let i = 0; i < 5; i++) {
      const erro = await emitir(ORG_PESSOAL, {
        tipo: "uso",
        userId: VIEWER,
        criadoPor: VIEWER,
        expiraEm: daquiA(90 * 86400),
      });
      expect(erro, `uso ${i + 1}: ${erro?.message}`).toBeNull();
    }
    const sexto = await emitir(ORG_PESSOAL, {
      tipo: "uso",
      userId: VIEWER,
      criadoPor: VIEWER,
      expiraEm: daquiA(90 * 86400),
    });
    expect(sexto?.code).toBe("PT409");
    expect(sexto!.message).toContain("limite por pessoa");
    expect(await vivos(ORG_PESSOAL)).toBe(5);

    // Outra pessoa da mesma empresa segue emitindo: o teto é de cada um.
    expect(
      await emitir(ORG_PESSOAL, {
        tipo: "uso",
        userId: OUTRA_PESSOA,
        criadoPor: OUTRA_PESSOA,
        expiraEm: daquiA(86400),
      }),
    ).toBeNull();

    // Revogar um libera a vaga da própria pessoa.
    await pool.query(
      `update public.api_tokens set revoked_at = now()
        where id = (select id from public.api_tokens
                     where organization_id = $1 and user_id = $2 and revoked_at is null
                     order by created_at limit 1)`,
      [ORG_PESSOAL, VIEWER],
    );
    expect(
      await emitir(ORG_PESSOAL, {
        tipo: "uso",
        userId: VIEWER,
        criadoPor: VIEWER,
        expiraEm: daquiA(86400),
      }),
    ).toBeNull();
  });

  it("emissões simultâneas da mesma pessoa não furam o teto", async () => {
    await pool.query(
      `update public.api_tokens set revoked_at = now() where organization_id = $1 and user_id = $2`,
      [ORG_PESSOAL, OUTRA_PESSOA],
    );
    const resultados = await Promise.all(
      Array.from({ length: 6 }, () =>
        emitir(ORG_PESSOAL, {
          tipo: "uso",
          userId: OUTRA_PESSOA,
          criadoPor: OUTRA_PESSOA,
          expiraEm: daquiA(86400),
        }),
      ),
    );
    expect(resultados.filter((r) => r === null)).toHaveLength(5);
    expect(resultados.filter((r) => r?.code === "PT409")).toHaveLength(1);
  });
});

describe("janela máxima nas funções de métrica (9971)", () => {
  async function chamar(sqlDaChamada: string, args: unknown[]): Promise<{ code?: string } | null> {
    try {
      await pool.query(sqlDaChamada, args);
      return null;
    } catch (e) {
      return erroDe(e);
    }
  }

  it("fn_atrito_metrics recusa janela de 400 dias com 22023 e aceita 366", async () => {
    const atrito = `select public.fn_atrito_metrics($1::uuid, $2::timestamptz, $3::timestamptz)`;
    expect(
      (await chamar(atrito, [ORG, "2025-01-01T00:00:00Z", "2026-02-05T00:00:00Z"]))?.code,
    ).toBe("22023");
    expect(await chamar(atrito, [ORG, "2025-01-01T00:00:00Z", "2026-01-02T00:00:00Z"])).toBeNull();
  });

  it("fn_activity_report recusa janela de 100 dias com 22023 e aceita 92", async () => {
    const relatorio = `select public.fn_activity_report($1::uuid, $2::timestamptz, $3::timestamptz)`;
    expect(
      (await chamar(relatorio, [ORG, "2026-01-01T00:00:00Z", "2026-04-11T00:00:00Z"]))?.code,
    ).toBe("22023");
    expect(
      await chamar(relatorio, [ORG, "2026-01-01T00:00:00Z", "2026-04-03T00:00:00Z"]),
    ).toBeNull();
  });

  it("as duas seguem chamáveis por authenticated e não por anon", async () => {
    for (const assinatura of [
      "public.fn_atrito_metrics(uuid, timestamptz, timestamptz, int, float8, int)",
      "public.fn_activity_report(uuid, timestamptz, timestamptz, text, int)",
    ]) {
      const { rows } = await pool.query<{ auth: boolean; anon: boolean }>(
        `select has_function_privilege('authenticated', $1, 'execute') as auth,
                has_function_privilege('anon', $1, 'execute') as anon`,
        [assinatura],
      );
      expect(rows[0], assinatura).toEqual({ auth: true, anon: false });
    }
  });
});

describe("bucket ai-policy sem escrita pela sessão (9971)", () => {
  it("sobra só a policy de leitura", async () => {
    const { rows } = await pool.query<{ policyname: string }>(
      `select policyname from pg_policies
        where schemaname = 'storage' and tablename = 'objects'
          and policyname in ('tenant_read_ai_policy', 'tenant_write_ai_policy', 'tenant_delete_ai_policy')
        order by policyname`,
    );
    expect(rows.map((r) => r.policyname)).toEqual(["tenant_read_ai_policy"]);
  });
});
