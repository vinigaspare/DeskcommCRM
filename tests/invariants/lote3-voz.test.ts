import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql, writeCountAs } from "./gov-helpers";

/**
 * TRONCO DERIVADO E A VEZ DAS CAMPANHAS (migration 9957), no banco.
 *
 * 1. A sessão (`authenticated`) só grava em `voip_trunk_settings.endpoint_name` o
 *    nome derivado da organização, `org-<uuid>-trunk-endpoint`; a chave de serviço
 *    segue gravando o que precisa. A linha que já tinha outro nome volta ao
 *    derivado quando o bloco é aplicado. Quem disca recalcula o derivado
 *    (`lib/voip/discagem.ts`), e isto fecha a coluna para quem lê a tela.
 * 2. `fn_campanhas_da_rodada` reparte a vez entre as empresas: a primeira
 *    campanha em andamento de cada empresa vem antes da segunda de qualquer uma,
 *    a ordem dentro da empresa é a de início, empresa que não opera fica fora, e
 *    quem vem primeiro gira a cada minuto. Só a chave de serviço a executa.
 *
 * O banco é compartilhado com os outros arquivos da suíte, que podem ter
 * campanhas em andamento: as asserções olham a posição relativa das campanhas
 * daqui, e a de rodízio lê tudo numa transação `repeatable read`.
 */

const id = (n: number) => `fe000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const EMPRESA_A = id(1);
const EMPRESA_B = id(2);
const EMPRESA_PARADA = id(3);
const ADMIN_A = id(10);
const SESSAO = (org: string) => `fe000000-1111-4000-8000-${org.slice(-12)}`;
const derivado = (org: string) => `org-${org}-trunk-endpoint`;

const RAIZ = join(__dirname, "..", "..");
const ABRE = "-- ---- tronco derivado e a vez das campanhas (migration 9957) ----";
const FECHA = "-- ---- fim: tronco derivado e a vez das campanhas (migration 9957) ----";

function bloco(texto: string): string {
  const i = texto.lastIndexOf(ABRE);
  const f = texto.indexOf(FECHA, i);
  if (i < 0 || f < 0) throw new Error("bloco da migration 9957 não encontrado");
  return texto.slice(i, f + FECHA.length);
}

const BASELINE = readFileSync(join(RAIZ, "supabase/baseline.sql"), "utf8");
const MIGRATION = readFileSync(
  join(RAIZ, "supabase/migrations/20261110150000_9957_tronco_derivado_e_vez_das_campanhas.sql"),
  "utf8",
);

/** O erro do psql, para comparar o motivo da recusa. */
function erroDe(fn: () => unknown): string {
  try {
    fn();
    return "";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN_A}', 'lote3-voz-admin@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, status) values
      ('${EMPRESA_A}', 'lote3-voz-a', 'Lote 3 Voz A', 'Lote 3 Voz A', 'active'),
      ('${EMPRESA_B}', 'lote3-voz-b', 'Lote 3 Voz B', 'Lote 3 Voz B', 'active'),
      ('${EMPRESA_PARADA}', 'lote3-voz-parada', 'Lote 3 Voz Parada', 'Lote 3 Voz Parada', 'active')
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${ADMIN_A}', '${EMPRESA_A}', 'admin', now()) on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${SESSAO(EMPRESA_A)}', '${EMPRESA_A}', 'lote3-voz-a', '\\x00'::bytea),
      ('${SESSAO(EMPRESA_B)}', '${EMPRESA_B}', 'lote3-voz-b', '\\x00'::bytea),
      ('${SESSAO(EMPRESA_PARADA)}', '${EMPRESA_PARADA}', 'lote3-voz-parada', '\\x00'::bytea)
      on conflict do nothing;
  `);
});

afterAll(() => {
  // As campanhas em andamento daqui não ficam para a rodada de outro arquivo.
  sql(`
    delete from public.campaigns where organization_id in ('${EMPRESA_A}', '${EMPRESA_B}', '${EMPRESA_PARADA}');
    delete from public.voip_trunk_settings where organization_id = '${EMPRESA_A}';
  `);
});

describe("o bloco da 9957 no baseline", () => {
  it("é o mesmo da migration", () => {
    expect(bloco(BASELINE)).toBe(bloco(MIGRATION));
  });
});

describe("o nome do endpoint do tronco é o derivado da organização", () => {
  const trunk = (nome: string) =>
    `insert into public.voip_trunk_settings (organization_id, host, username, password_encrypted, password_iv,
       password_tag, password_last4, endpoint_name)
     values ('${EMPRESA_A}', 'sip.invalid', 'ramal', '\\x01', '\\x02', '\\x03', '0000', '${nome}')`;
  const nomeGravado = () =>
    sql(`select endpoint_name from public.voip_trunk_settings where organization_id = '${EMPRESA_A}';`);

  beforeAll(() => {
    sql(`delete from public.voip_trunk_settings where organization_id = '${EMPRESA_A}';`);
  });

  it("o admin, pela sessão, não grava outro nome ao criar", () => {
    expect(erroDe(() => writeCountAs(ADMIN_A, trunk(derivado(EMPRESA_B))))).toContain("endpoint_do_tronco_derivado");
    expect(erroDe(() => writeCountAs(ADMIN_A, trunk("PJSIP/trunk-endpoint")))).toContain("endpoint_do_tronco_derivado");
    expect(sql(`select count(*) from public.voip_trunk_settings where organization_id = '${EMPRESA_A}';`)).toBe("0");
  });

  it("CONTROLE: o admin, pela sessão, grava o derivado", () => {
    expect(writeCountAs(ADMIN_A, trunk(derivado(EMPRESA_A)))).toBe(1);
    expect(nomeGravado()).toBe(derivado(EMPRESA_A));
  });

  it("o admin, pela sessão, não troca o nome de uma linha que existe", () => {
    expect(
      erroDe(() =>
        writeCountAs(
          ADMIN_A,
          `update public.voip_trunk_settings set endpoint_name = '${derivado(EMPRESA_B)}' where organization_id = '${EMPRESA_A}'`,
        ),
      ),
    ).toContain("endpoint_do_tronco_derivado");
    expect(nomeGravado()).toBe(derivado(EMPRESA_A));
  });

  it("CONTROLE: o admin, pela sessão, segue mudando as outras colunas", () => {
    expect(
      writeCountAs(
        ADMIN_A,
        `update public.voip_trunk_settings set is_active = false, host = 'sip2.invalid' where organization_id = '${EMPRESA_A}'`,
      ),
    ).toBe(1);
    expect(sql(`select host || '|' || is_active from public.voip_trunk_settings where organization_id = '${EMPRESA_A}';`)).toBe(
      "sip2.invalid|false",
    );
  });

  it("a linha gravada com outro nome volta ao derivado quando o bloco é aplicado, e reaplicar não muda nada", () => {
    const out = sql(`
      begin;
      update public.voip_trunk_settings set endpoint_name = 'PJSIP/trunk-endpoint' where organization_id = '${EMPRESA_A}';
      ${bloco(BASELINE)}
      ${bloco(BASELINE)}
      select 'nome=' || endpoint_name from public.voip_trunk_settings where organization_id = '${EMPRESA_A}';
      rollback;
    `);
    expect(out.split("\n").filter((l) => l.startsWith("nome="))).toEqual([`nome=${derivado(EMPRESA_A)}`]);
  });
});

describe("a vez das campanhas na rodada", () => {
  /** A empresa A tem 31 campanhas mais antigas que a única da B; a parada tem as mais antigas de todas. */
  beforeAll(() => {
    const linhas: string[] = [];
    for (let i = 0; i < 31; i++) {
      linhas.push(`('${id(1000 + i)}', '${EMPRESA_A}', 'a${i}', '${SESSAO(EMPRESA_A)}', 'consent', 'running',
        now() - interval '10 days' + make_interval(mins => ${i}))`);
    }
    linhas.push(`('${id(2000)}', '${EMPRESA_B}', 'b0', '${SESSAO(EMPRESA_B)}', 'consent', 'running', now() - interval '1 hour')`);
    linhas.push(`('${id(3000)}', '${EMPRESA_PARADA}', 'p0', '${SESSAO(EMPRESA_PARADA)}', 'consent', 'running', now() - interval '20 days')`);
    sql(`
      insert into public.campaigns (id, organization_id, name, channel_session_id, base_legal, status, started_at)
        values ${linhas.join(",\n")} on conflict do nothing;
      update public.organizations set status = 'suspended', suspended_kind = 'administrativa' where id = '${EMPRESA_PARADA}';
    `);
  });

  const vez = (teto: number, minuto = 0): string[] =>
    sql(`select campaign_id from public.fn_campanhas_da_rodada(${teto}, ${minuto});`)
      .split("\n")
      .filter(Boolean);

  it("a primeira da B vem antes da segunda da A, mesmo iniciada depois de todas as da A", () => {
    const ordem = vez(1000);
    expect(ordem).toContain(id(2000));
    expect(ordem.indexOf(id(2000))).toBeLessThan(ordem.indexOf(id(1001)));
    expect(ordem.indexOf(id(1000))).toBeLessThan(ordem.indexOf(id(1001)));
  });

  it("na janela de 30 da rodada a B entra, se não houver mais de 30 empresas em andamento", () => {
    const empresas = Number(
      sql(`select count(distinct c.organization_id) from public.campaigns c join public.organizations o on o.id = c.organization_id
           where c.status = 'running' and o.status = 'active';`),
    );
    if (empresas <= 30) expect(vez(30)).toContain(id(2000));
  });

  it("dentro da empresa a ordem é a de início", () => {
    const idsDaA = new Set(Array.from({ length: 31 }, (_, i) => id(1000 + i)));
    const daA = vez(1000).filter((c) => idsDaA.has(c));
    expect(daA).toEqual(Array.from({ length: 31 }, (_, i) => id(1000 + i)));
  });

  it("empresa que não opera fica fora", () => {
    expect(vez(1000)).not.toContain(id(3000));
  });

  it("quem vem primeiro gira a cada minuto, e toda empresa em andamento chega à frente", () => {
    const out = sql(`
      begin isolation level repeatable read;
      select 'n=' || count(distinct c.organization_id) from public.campaigns c join public.organizations o on o.id = c.organization_id
       where c.status = 'running' and o.status = 'active';
      select 'frente=' || string_agg(primeira::text, ',' order by minuto)
        from generate_series(0, 200) as minuto,
             lateral (select campaign_id as primeira from public.fn_campanhas_da_rodada(1, minuto)) v;
      select 'comvez=' || string_agg(distinct c.organization_id::text, ',')
        from public.fn_campanhas_da_rodada(1000, 0) f join public.campaigns c on c.id = f.campaign_id;
      commit;
    `);
    const linha = (prefixo: string) => {
      const l = out.split("\n").find((x) => x.startsWith(prefixo));
      if (!l) throw new Error(`sem ${prefixo} na saída: ${out}`);
      return l.slice(prefixo.length);
    };
    const n = Number(linha("n="));
    const frente = linha("frente=").split(",");
    const comVez = linha("comvez=");
    // Em n minutos seguidos, n primeiras diferentes, e cada uma é de uma empresa diferente.
    const orgDe = (campanha: string) => sql(`select organization_id from public.campaigns where id = '${campanha}';`);
    const empresasNaFrente = new Set(frente.slice(0, n).map(orgDe));
    expect(empresasNaFrente.size).toBe(n);
    expect(new Set(comVez.split(","))).toEqual(empresasNaFrente);
    expect(empresasNaFrente).toContain(EMPRESA_B);
  });

  it("só a chave de serviço executa a função", () => {
    for (const papel of ["anon", "authenticated"]) {
      expect(sql(`select has_function_privilege('${papel}', 'public.fn_campanhas_da_rodada(integer, bigint)', 'execute');`)).toBe("f");
    }
    expect(sql(`select has_function_privilege('service_role', 'public.fn_campanhas_da_rodada(integer, bigint)', 'execute');`)).toBe("t");
    expect(sql(`select has_function_privilege('authenticated', 'public.fn_endpoint_do_tronco_derivado()', 'execute');`)).toBe("f");
  });
});
