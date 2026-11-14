/**
 * Lote 7, frente do kit, contra Postgres real com o `baseline.sql` aplicado.
 *
 * O restore reaplica os apagamentos a pedido (LGPD) do banco que ele substitui
 * (decisão do dono em 13/11/2026). O `restore.sh` copia a lista do banco
 * anterior para o esquema `deskcomm_restauracao` do banco de destino e, depois
 * do restore, roda `hostgator-setup-kit/reaplicar-apagamentos.sql`. Aqui o MESMO
 * DDL do `restore.sh` (lido do arquivo) e o MESMO SQL do kit rodam contra um
 * banco que faz o papel do restaurado, e a lista do "banco anterior" é
 * carregada à mão no esquema à parte.
 *
 * O que se prova:
 *   1. quem o banco anterior anonimizou e o backup trouxe inteiro volta a ser
 *      anonimizado, pela função do produto (auditoria `lgpd.redact_executed`);
 *   2. quem nem existe mais no banco anterior e casa com uma marca de apagamento
 *      dele também;
 *   3. quem está vivo no banco anterior não é tocado, mesmo casando com uma
 *      marca; nem quem não casa com nada; nem a mesma pessoa noutra empresa;
 *   4. as marcas do banco anterior passam a valer no restaurado;
 *   5. rodar de novo não faz nada; sem a lista carregada, recusa.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PORTA = process.env.TEST_DB_PORT ?? "54329";
const pool = new pg.Pool({
  connectionString:
    process.env.TEST_DATABASE_URL ?? `postgres://postgres:postgres@127.0.0.1:${PORTA}/postgres`,
  max: 2,
});

const RAIZ = path.resolve(__dirname, "../..");
const SQL_DO_KIT = readFileSync(path.join(RAIZ, "hostgator-setup-kit/reaplicar-apagamentos.sql"), "utf8");

/** O DDL do esquema à parte, tirado do restore.sh (o que o kit executa de fato). */
function ddlDoRestore(): string {
  const fonte = readFileSync(path.join(RAIZ, "hostgator-setup-kit/restore.sh"), "utf8");
  const m = fonte.match(/\/\*apagamentos-preparar\*\/([\s\S]*?)" \\\n/);
  if (!m?.[1]) throw new Error("não achei o DDL do esquema de apagamentos no restore.sh");
  return m[1].replaceAll("${ESQUEMA_DOS_APAGAMENTOS}", "deskcomm_restauracao");
}

const ORG = "fb720000-0000-4000-8000-000000000001";
const ORG_B = "fb720000-0000-4000-8000-000000000002";
const ORG_SUMIDA = "fb720000-0000-4000-8000-000000000003";
const APAGADO_DEPOIS = "fb720000-2222-4000-8000-000000000001";
const VIVO_COM_MARCA = "fb720000-2222-4000-8000-000000000002";
const SUMIU_E_CASA = "fb720000-2222-4000-8000-000000000003";
const SUMIU_SEM_MARCA = "fb720000-2222-4000-8000-000000000004";
const MESMO_NUMERO_EM_B = "fb720000-2222-4000-8000-000000000005";
const MARCA_SUMIU = "fb720000-3333-4000-8000-000000000001";
const MARCA_VIVO = "fb720000-3333-4000-8000-000000000002";
const MARCA_ORG_SUMIDA = "fb720000-3333-4000-8000-000000000003";

const TEL_APAGADO = "+5511900000001";
const TEL_VIVO = "+5511900000002";
const TEL_SUMIU = "+5511900000003";
const TEL_SEM_MARCA = "+5511900000004";

type Linha = Record<string, unknown>;

async function q(texto: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await pool.query(texto, valores)).rows as Linha[];
}

/** Roda o SQL do kit numa sessão própria (ele cria tabela temporária). */
async function reaplicar(): Promise<string[]> {
  const db = await pool.connect();
  try {
    const r = (await db.query(SQL_DO_KIT)) as unknown as pg.QueryResult[] | pg.QueryResult;
    const resultados = Array.isArray(r) ? r : [r];
    return resultados.flatMap((x) => (x.rows ?? []).map((l) => String(Object.values(l)[0])));
  } finally {
    db.release();
  }
}

async function contato(id: string): Promise<Linha> {
  const [l] = await q(
    "select name, phone_number, is_anonymized from public.contacts where id = $1",
    [id],
  );
  if (!l) throw new Error(`contato ${id} sumiu`);
  return l;
}

/** A marca como o banco anterior a teria: HMAC dos dígitos com sal próprio. */
function marca(id: string, org: string, telefone: string): string {
  const digitos = telefone.replace(/\D/g, "");
  return `insert into deskcomm_restauracao.marcas (id, organization_id, sal, marca_telefone, marca_lid, created_at)
    select '${id}', '${org}', s.sal, hmac(convert_to('${digitos}', 'UTF8'), s.sal, 'sha256'), null, now()
      from (select gen_random_bytes(32) as sal) s;`;
}

async function carregarListaDoAnterior(): Promise<void> {
  await q(ddlDoRestore());
  // pgcrypto mora em `extensions` no Supabase e em `public` num Postgres puro.
  await q(`
    set search_path = public, extensions;
    insert into deskcomm_restauracao.contatos (id, organization_id, is_anonymized) values
      ('${APAGADO_DEPOIS}', '${ORG}', true),
      ('${VIVO_COM_MARCA}', '${ORG}', false);
    ${marca(MARCA_SUMIU, ORG, TEL_SUMIU)}
    ${marca(MARCA_VIVO, ORG, TEL_VIVO)}
    ${marca(MARCA_ORG_SUMIDA, ORG_SUMIDA, TEL_SUMIU)}
  `);
}

beforeAll(async () => {
  await q(`
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'fb72-restaurada', 'Restaurada', 'Restaurada'),
      ('${ORG_B}', 'fb72-outra', 'Outra', 'Outra')
      on conflict (id) do nothing;
    insert into public.contacts (id, organization_id, name, phone_number) values
      ('${APAGADO_DEPOIS}', '${ORG}', 'Ana Pediu Para Sair', '${TEL_APAGADO}'),
      ('${VIVO_COM_MARCA}', '${ORG}', 'Bruno Voltou Depois', '${TEL_VIVO}'),
      ('${SUMIU_E_CASA}', '${ORG}', 'Carla Duplicada', '${TEL_SUMIU}'),
      ('${SUMIU_SEM_MARCA}', '${ORG}', 'Davi Sem Marca', '${TEL_SEM_MARCA}'),
      ('${MESMO_NUMERO_EM_B}', '${ORG_B}', 'Carla em B', '${TEL_SUMIU}')
      on conflict (id) do nothing;
  `);
});

afterAll(async () => {
  await q("drop schema if exists deskcomm_restauracao cascade");
  await pool.end();
});

describe("restore reaplica os apagamentos do banco anterior", () => {
  it("sem a lista carregada, o SQL do kit recusa e não anonimiza ninguém", async () => {
    await q("drop schema if exists deskcomm_restauracao cascade");
    await expect(reaplicar()).rejects.toThrow(/não foi carregada/);
    expect((await contato(APAGADO_DEPOIS))["is_anonymized"]).toBe(false);
  });

  it("anonimiza de novo quem o banco anterior apagou e quem casa com uma marca dele", async () => {
    await carregarListaDoAnterior();
    const saida = await reaplicar();
    expect(saida).toContain("reaplicados|2");
    expect(saida.filter((l) => l.startsWith("falha|"))).toEqual([]);

    for (const id of [APAGADO_DEPOIS, SUMIU_E_CASA]) {
      const c = await contato(id);
      expect(c["is_anonymized"]).toBe(true);
      expect(c["phone_number"]).toBeNull();
      expect(String(c["name"])).toMatch(/^Cliente Anonimizado/);
    }
  });

  it("a anonimização é a do produto: deixa o registro na auditoria", async () => {
    const linhas = await q(
      `select resource_id::text as id from public.api_audit_log
        where action = 'lgpd.redact_executed' and organization_id = $1
          and resource_id = any($2::uuid[])`,
      [ORG, [APAGADO_DEPOIS, SUMIU_E_CASA]],
    );
    expect(new Set(linhas.map((l) => l["id"]))).toEqual(new Set([APAGADO_DEPOIS, SUMIU_E_CASA]));
  });

  it("não toca em quem está vivo no anterior, em quem não casa, nem na mesma pessoa noutra empresa", async () => {
    expect(await contato(VIVO_COM_MARCA)).toMatchObject({ is_anonymized: false, phone_number: TEL_VIVO });
    expect(await contato(SUMIU_SEM_MARCA)).toMatchObject({ is_anonymized: false, phone_number: TEL_SEM_MARCA });
    expect(await contato(MESMO_NUMERO_EM_B)).toMatchObject({ is_anonymized: false, phone_number: TEL_SUMIU });
  });

  it("as marcas do anterior passam a valer no restaurado, sem a de empresa que não existe nele", async () => {
    const ids = (
      await q("select id::text as id from public.lgpd_marcas_de_apagamento where id = any($1::uuid[])", [
        [MARCA_SUMIU, MARCA_VIVO, MARCA_ORG_SUMIDA],
      ])
    ).map((l) => l["id"]);
    expect(new Set(ids)).toEqual(new Set([MARCA_SUMIU, MARCA_VIVO]));
    const [r] = await q("select public.fn_titular_apagado_a_pedido($1, $2, null) as apagado", [ORG, TEL_SUMIU]);
    expect(r?.["apagado"]).toBe(true);
  });

  it("rodar de novo não anonimiza ninguém a mais", async () => {
    const saida = await reaplicar();
    expect(saida).toContain("reaplicados|0");
    expect((await contato(VIVO_COM_MARCA))["is_anonymized"]).toBe(false);
  });
});
