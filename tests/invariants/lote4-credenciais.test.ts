import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * CREDENCIAIS PELA SESSÃO (migration 9958), no banco.
 *
 * - `api_tokens`: pela sessão, quem administra a empresa cria token de
 *   integração em nome próprio e revoga em nome próprio. Token de uso e de
 *   implantação nascem só pelo servidor, e nenhuma linha troca de dono, de tipo
 *   ou de hash pela sessão.
 * - `user_organizations`: o vínculo com a empresa nasce pelo servidor (ou pelo
 *   admin da instalação), e um vínculo existente não troca de pessoa nem de
 *   empresa por UPDATE. Papel e revogação seguem como eram.
 * - Bucket `lgpd-exports`: a exportação do titular e o atestado só são lidos
 *   pela sessão de quem administra a empresa.
 * - `channel_sessions`: o token da URL de entrada, a URL registrada na Meta e
 *   as credenciais cifradas do canal saem da leitura da sessão; o resto da
 *   linha segue legível.
 */

const id = (n: number) => `fa400000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = id(1);
const ORG_FORA = id(2);
const ADMIN = id(11);
const COLEGA = id(12);
const VIEWER = id(13);
const DE_FORA = id(14);
const TOKEN_USO = id(21);
const TOKEN_INTEGRACAO = id(22);
const CANAL = id(31);

const RAIZ = join(__dirname, "..", "..");
const ABRE = "-- ---- credenciais: token de uso, exportação do titular e token do canal (migration 9958) ----";
const FECHA = "-- ---- fim: credenciais: token de uso, exportação do titular e token do canal (migration 9958) ----";

function bloco(texto: string): string {
  const i = texto.lastIndexOf(ABRE);
  const f = texto.indexOf(FECHA, i);
  if (i < 0 || f < 0) throw new Error("bloco da migration 9958 não encontrado");
  return texto.slice(i, f + FECHA.length);
}

const BASELINE = readFileSync(join(RAIZ, "supabase/baseline.sql"), "utf8");
const MIGRATION = readFileSync(join(RAIZ, "supabase/migrations/20261111100000_9958_credenciais_da_sessao.sql"), "utf8");

/**
 * Roda `corpo` como `usuario`, numa transação desfeita no fim, e devolve o que
 * vem depois de `R:`. Erro do banco (RLS, privilégio de coluna) vira exceção.
 */
function como(usuario: string, corpo: string): string {
  const out = sql(`
    begin;
    set local role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${usuario}","aal":"aal1","role":"authenticated"}', true);
    ${corpo}
    rollback;
  `);
  const linha = out.split("\n").find((l) => l.startsWith("R:"));
  if (linha === undefined) throw new Error(`sem resposta: ${out}`);
  return linha.slice(2);
}

/** Quantas linhas a escrita alcançou, como `usuario`. */
const escreve = (usuario: string, dml: string) =>
  como(usuario, `with w as (${dml} returning 1) select 'R:' || count(*) from w;`);

/** Mensagem do erro, ou "passou" quando não houve erro. */
function recusa(fn: () => unknown): string {
  try {
    fn();
    return "passou";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

const RLS = /row-level security/;
const PRIVILEGIO = /permission denied/;

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'lote4-cred-admin@invariant.test'),
      ('${COLEGA}', 'lote4-cred-colega@invariant.test'),
      ('${VIEWER}', 'lote4-cred-viewer@invariant.test'),
      ('${DE_FORA}', 'lote4-cred-fora@invariant.test')
    on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'lote4-cred', 'Credenciais', 'Credenciais'),
      ('${ORG_FORA}', 'lote4-cred-fora', 'Credenciais Fora', 'Credenciais Fora')
    on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN}', '${ORG}', 'admin', now()),
      ('${COLEGA}', '${ORG}', 'agent', now()),
      ('${VIEWER}', '${ORG}', 'viewer', now()),
      ('${DE_FORA}', '${ORG_FORA}', 'admin', now())
    on conflict do nothing;
    insert into public.api_tokens (id, organization_id, created_by, name, prefix, token_hash, scopes, tipo, user_id) values
      ('${TOKEN_USO}', '${ORG}', '${COLEGA}', 'Uso da colega', 'dsk_fa400001', '\\x01'::bytea, '["mcp:read"]'::jsonb, 'uso', '${COLEGA}'),
      ('${TOKEN_INTEGRACAO}', '${ORG}', '${ADMIN}', 'Integração', 'dsk_fa400002', '\\x02'::bytea, '["mcp:read"]'::jsonb, 'integracao', null)
    on conflict do nothing;
    insert into public.channel_sessions
      (id, organization_id, waha_session_name, display_name, webhook_path_token, webhook_secret_encrypted,
       meta_token_encrypted, meta_webhook_override_uri)
      values ('${CANAL}', '${ORG}', 'lote4-cred-canal', 'Canal fictício', 'token-ficticio-9958', '\\x00'::bytea,
              '\\x01'::bytea, 'https://exemplo.test/webhook/token-ficticio-9958')
    on conflict do nothing;
    alter table storage.objects enable row level security;
    grant select on storage.objects to authenticated;
    insert into storage.objects (bucket_id, name) values ('lgpd-exports', '${ORG}/exportacao-ficticia.json');
  `);
}, 60_000);

describe("o bloco da 9958", () => {
  it("é o mesmo no baseline e na migration e reaplica sem erro", () => {
    expect(bloco(BASELINE)).toBe(bloco(MIGRATION));
    sql(`begin; ${bloco(BASELINE)} ${bloco(BASELINE)} rollback;`);
  });

  it("as duas tabelas seguem graváveis pela sessão aos olhos das travas do suporte e da prova do fator", () => {
    const linha = lastLine(
      sql(`
        select string_agg(c.relname || ':' || p.polname, ',' order by c.relname, p.polname)
          from pg_policy p join pg_class c on c.oid = p.polrelid
         where c.relname in ('api_tokens', 'user_organizations')
           and (p.polname like 'support_write_%' or p.polname like 'mfa_provada%');
      `),
    );
    for (const t of ["api_tokens", "user_organizations"]) {
      for (const p of ["support_write_insert", "support_write_update", "support_write_delete"]) {
        expect(linha).toContain(`${t}:${p}`);
      }
    }
    expect(linha).toContain("api_tokens:mfa_provada");
    expect(linha).toContain("user_organizations:mfa_provada_update");
  });
});

describe("api_tokens: a sessão só cria integração em nome próprio e só revoga", () => {
  const inserir = (criador: string, tipo: string, dono: string | null, prefixo: string) =>
    escreve(
      ADMIN,
      `insert into public.api_tokens (organization_id, created_by, name, prefix, token_hash, scopes, tipo, user_id)
         values ('${ORG}', '${criador}', 'x', '${prefixo}', '\\x03'::bytea, '["mcp:read"]'::jsonb, '${tipo}', ${dono ? `'${dono}'` : "null"})`,
    );

  it("admin não cria token de uso para a colega", () => {
    expect(recusa(() => inserir(COLEGA, "uso", COLEGA, "dsk_fa400003"))).toMatch(RLS);
    expect(recusa(() => inserir(ADMIN, "uso", COLEGA, "dsk_fa400004"))).toMatch(RLS);
  });

  it("nem token de uso ou de implantação para si pela sessão: esses nascem pelo servidor", () => {
    expect(recusa(() => inserir(ADMIN, "uso", ADMIN, "dsk_fa400005"))).toMatch(RLS);
    expect(recusa(() => inserir(ADMIN, "implantacao", null, "dsk_fa400006"))).toMatch(RLS);
  });

  it("nem integração em nome de outra pessoa", () => {
    expect(recusa(() => inserir(COLEGA, "integracao", null, "dsk_fa400007"))).toMatch(RLS);
  });

  it("CONTROLE: admin cria integração em nome próprio, como a tela de Tokens de API", () => {
    expect(inserir(ADMIN, "integracao", null, "dsk_fa400008")).toBe("1");
  });

  it("nenhuma linha troca de hash, de dono ou de tipo pela sessão", () => {
    for (const set of [
      `token_hash = '\\x09'::bytea`,
      `user_id = '${ADMIN}'`,
      `created_by = '${ADMIN}'`,
      `tipo = 'integracao'`,
      `scopes = '["mcp:read","mcp:write"]'::jsonb`,
    ]) {
      expect(recusa(() => escreve(ADMIN, `update public.api_tokens set ${set} where id = '${TOKEN_USO}'`)), set).toMatch(PRIVILEGIO);
    }
  });

  it("CONTROLE: admin revoga em nome próprio, como a rota de revogação", () => {
    expect(
      escreve(ADMIN, `update public.api_tokens set revoked_at = now(), revoked_by = '${ADMIN}', updated_at = now() where id = '${TOKEN_USO}'`),
    ).toBe("1");
  });

  it("a revogação não sai em nome de outra pessoa nem desfaz uma revogação", () => {
    expect(
      recusa(() => escreve(ADMIN, `update public.api_tokens set revoked_at = now(), revoked_by = '${COLEGA}' where id = '${TOKEN_USO}'`)),
    ).toMatch(RLS);
    expect(
      recusa(() => escreve(ADMIN, `update public.api_tokens set revoked_at = null, revoked_by = '${ADMIN}' where id = '${TOKEN_USO}'`)),
    ).toMatch(RLS);
  });

  it("a sessão não apaga token", () => {
    expect(escreve(ADMIN, `delete from public.api_tokens where id = '${TOKEN_INTEGRACAO}'`)).toBe("0");
  });

  it("abaixo de admin, nada muda: a colega não revoga nem cria", () => {
    expect(escreve(COLEGA, `update public.api_tokens set revoked_at = now(), revoked_by = '${COLEGA}' where id = '${TOKEN_USO}'`)).toBe("0");
    expect(
      recusa(() =>
        escreve(
          COLEGA,
          `insert into public.api_tokens (organization_id, created_by, name, prefix, token_hash, scopes)
             values ('${ORG}', '${COLEGA}', 'x', 'dsk_fa400009', '\\x04'::bytea, '[]'::jsonb)`,
        ),
      ),
    ).toMatch(RLS);
  });
});

describe("user_organizations: o vínculo não nasce nem troca de pessoa pela sessão", () => {
  it("admin não vincula pessoa de outra empresa à sua", () => {
    expect(
      recusa(() =>
        escreve(
          ADMIN,
          `insert into public.user_organizations (user_id, organization_id, role, accepted_at)
             values ('${DE_FORA}', '${ORG}', 'agent', now())`,
        ),
      ),
    ).toMatch(RLS);
  });

  it("admin não troca a pessoa nem a empresa de um vínculo existente", () => {
    expect(
      recusa(() => escreve(ADMIN, `update public.user_organizations set user_id = '${DE_FORA}' where user_id = '${COLEGA}' and organization_id = '${ORG}'`)),
    ).toMatch(PRIVILEGIO);
    expect(
      recusa(() =>
        escreve(ADMIN, `update public.user_organizations set organization_id = '${ORG_FORA}' where user_id = '${COLEGA}' and organization_id = '${ORG}'`),
      ),
    ).toMatch(PRIVILEGIO);
  });

  it("CONTROLE: admin muda o papel e revoga, como a tela de Equipe", () => {
    expect(
      escreve(ADMIN, `update public.user_organizations set role = 'manager', updated_at = now() where user_id = '${COLEGA}' and organization_id = '${ORG}'`),
    ).toBe("1");
    expect(
      escreve(ADMIN, `update public.user_organizations set revoked_at = now(), updated_at = now() where user_id = '${COLEGA}' and organization_id = '${ORG}'`),
    ).toBe("1");
  });
});

describe("lgpd-exports: a exportação do titular só é lida por admin", () => {
  const conta = `select 'R:' || count(*) from storage.objects where bucket_id = 'lgpd-exports' and name like '${ORG}/%';`;

  it("viewer e atendente não leem", () => {
    expect(como(VIEWER, conta)).toBe("0");
    expect(como(COLEGA, conta)).toBe("0");
  });

  it("admin de outra empresa não lê", () => {
    expect(como(DE_FORA, conta)).toBe("0");
  });

  it("CONTROLE: admin da empresa lê", () => {
    expect(como(ADMIN, conta)).toBe("1");
  });
});

describe("channel_sessions: segredos do canal fora da leitura da sessão", () => {
  const SEGREDOS = [
    "webhook_path_token",
    "meta_webhook_override_uri",
    "webhook_secret_encrypted",
    "meta_token_encrypted",
  ];

  it("nem viewer nem admin leem o token, a URL registrada ou a credencial cifrada", () => {
    for (const quem of [VIEWER, ADMIN]) {
      for (const coluna of SEGREDOS) {
        expect(
          recusa(() => como(quem, `select 'R:' || count(${coluna}) from public.channel_sessions where id = '${CANAL}';`)),
          `${quem}:${coluna}`,
        ).toMatch(PRIVILEGIO);
      }
    }
  });

  it("o filtro pelo token também não passa pela sessão", () => {
    expect(
      recusa(() => como(VIEWER, `select 'R:' || count(*) from public.channel_sessions where webhook_path_token = 'token-ficticio-9958';`)),
    ).toMatch(PRIVILEGIO);
  });

  it("CONTROLE: o resto da linha segue legível, e a contagem também", () => {
    expect(
      como(VIEWER, `select 'R:' || coalesce(string_agg(display_name || '|' || status, ','), '-') from public.channel_sessions where id = '${CANAL}';`),
    ).toBe("Canal fictício|STARTING");
    expect(como(VIEWER, `select 'R:' || count(*) from public.channel_sessions where id = '${CANAL}';`)).toBe("1");
  });

  it("todas as colunas do catálogo são legíveis pela sessão, menos o token, a URL e as cifradas", () => {
    const linha = lastLine(
      sql(`
        select coalesce(string_agg(a.attname || '=' || has_column_privilege('authenticated', 'public.channel_sessions'::regclass, a.attname, 'select'), ',' order by a.attname), '')
          from pg_attribute a
         where a.attrelid = 'public.channel_sessions'::regclass and a.attnum > 0 and not a.attisdropped
           and has_column_privilege('authenticated', 'public.channel_sessions'::regclass, a.attname, 'select')
               = (a.attname in ('webhook_path_token', 'meta_webhook_override_uri') or a.attname like '%\\_encrypted');
      `),
    );
    expect(linha).toBe("");
  });
});
