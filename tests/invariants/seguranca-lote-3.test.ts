import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { GOV_LEAD, GOV_ORG, GOV_PIPELINE, GOV_STAGE, lastLine, seedGov, sql, writeCountAs } from "./gov-helpers";

/**
 * OS LIMITES DO VÍNCULO DE AGÊNCIA E O QUE A REAPLICAÇÃO DO BASELINE NÃO PODE DESFAZER
 * (migration 9937).
 *
 * Agência: o dono revogou, só volta por convite da Equipe; quem deixa de ser admin
 * ativo da agência perde os vínculos nos clientes; quem entrou pela agência não
 * tira do dono o papel com que ele remove a agência.
 *
 * Reaplicação: as sessões ficam de fora enquanto a passada do kit corre, e cópia ou
 * preenchimento antigo roda uma vez só. Cada caso que recusa traz ao lado o caminho
 * legítimo aberto.
 */
const AGENCIA = "e1000000-0000-4000-8000-000000000001";
const EMPRESA = "e1000000-0000-4000-8000-000000000002";
const CHEFE = "e1000000-1111-4000-8000-000000000001";
const DONO = "e1000000-1111-4000-8000-000000000002";
const COLEGA = "e1000000-1111-4000-8000-000000000003";
const ATENDENTE = "e1000000-1111-4000-8000-000000000004";
const PLATAFORMA = "e1000000-1111-4000-8000-000000000005";
const CONTATO = "e1000000-2222-4000-8000-000000000001";

const BASELINE = readFileSync(join(process.cwd(), "supabase", "baseline.sql"), "utf8");
const KIT = readFileSync(join(process.cwd(), "hostgator-setup-kit", "_common.sh"), "utf8");

function novaPessoa(): string {
  const id = randomUUID();
  sql(`insert into auth.users(id, email) values ('${id}', '${id}@invariant.test');`);
  return id;
}

function vinculo(userId: string, orgId: string, role = "admin", viaAgencia = false): void {
  sql(`insert into public.user_organizations(user_id, organization_id, role, accepted_at, via_agencia)
         values ('${userId}', '${orgId}', '${role}', now(), ${viaAgencia});`);
}

function novoAdminDaAgencia(agencia = AGENCIA): string {
  const id = novaPessoa();
  vinculo(id, agencia);
  return id;
}

/** Como a rota: a chave de serviço chama a função com o ator da sessão. */
function entrar(userId: string, empresa = EMPRESA): string {
  return lastLine(
    sql(`set role service_role; select public.fn_agencia_entrar('${userId}', '${empresa}')::text;`),
  );
}

function recusaDe(acao: () => unknown): string {
  try {
    return `passou: ${String(acao())}`;
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

/** Papel, revogação e marca da linha, para conferir que a recusa não mexeu em nada. */
function linha(userId: string, orgId = EMPRESA): string {
  return lastLine(
    sql(`select role || '|' || (revoked_at is not null) || '|' || via_agencia || '|' || encerrado_pela_agencia
           from public.user_organizations where user_id = '${userId}' and organization_id = '${orgId}';`),
  );
}

function papelEContatos(userId: string, orgId = EMPRESA): string {
  return lastLine(
    sql(`set role authenticated;
         select set_config('request.jwt.claims', '{"sub":"${userId}","aal":"aal1"}', false);
         select coalesce(public.fn_user_role_in_org('${orgId}'), 'nenhum') || '|' ||
                (select count(*) from public.contacts where organization_id = '${orgId}');`),
  );
}

const revogar = (userId: string, orgId = EMPRESA) =>
  `update public.user_organizations set revoked_at = now(), updated_at = now() where user_id = '${userId}' and organization_id = '${orgId}'`;

beforeAll(() => {
  seedGov();
  sql(`
    insert into auth.users(id, email) values
      ('${CHEFE}', 'chefe@invariant.test'), ('${DONO}', 'dono@invariant.test'),
      ('${COLEGA}', 'colega@invariant.test'), ('${ATENDENTE}', 'atendente@invariant.test'),
      ('${PLATAFORMA}', 'plataforma@invariant.test');
    insert into public.organizations(id, slug, legal_name, display_name, e_agencia) values
      ('${AGENCIA}', 'lote3-agencia', 'Agência', 'Agência', true),
      ('${EMPRESA}', 'lote3-empresa', 'Empresa', 'Empresa', false);
    insert into public.agencia_empresas(agencia_id, organization_id) values ('${AGENCIA}', '${EMPRESA}');
    insert into public.user_organizations(user_id, organization_id, role, accepted_at) values
      ('${CHEFE}', '${AGENCIA}', 'admin', now()),
      ('${COLEGA}', '${AGENCIA}', 'admin', now()),
      ('${DONO}', '${EMPRESA}', 'admin', now()),
      ('${ATENDENTE}', '${EMPRESA}', 'agent', now());
    insert into public.contacts(id, organization_id, display_name) values ('${CONTATO}', '${EMPRESA}', 'Contato fictício');
    insert into public.platform_admins(user_id, scope, granted_by, reason) values ('${PLATAFORMA}', 'full', '${PLATAFORMA}', 'teste');
  `);
  entrar(COLEGA);
}, 60_000);

describe("a revogação do dono vale contra o painel da agência", () => {
  it("quem tinha vínculo próprio e foi revogado não volta como admin", () => {
    const pessoa = novoAdminDaAgencia();
    vinculo(pessoa, EMPRESA, "viewer");
    expect(writeCountAs(DONO, revogar(pessoa))).toBe(1);

    expect(recusaDe(() => entrar(pessoa))).toContain("vinculo_revogado_pelo_dono");
    expect(linha(pessoa)).toBe("viewer|true|false|false");
    expect(papelEContatos(pessoa)).toBe("nenhum|0");
  });

  it("quem entrou pela agência e foi revogado pelo dono também não volta", () => {
    const pessoa = novoAdminDaAgencia();
    entrar(pessoa);
    expect(writeCountAs(DONO, revogar(pessoa))).toBe(1);

    expect(recusaDe(() => entrar(pessoa))).toContain("vinculo_revogado_pelo_dono");
    expect(linha(pessoa)).toBe("admin|true|true|false");
  });

  it("admin da agência sem linha na empresa continua entrando", () => {
    const pessoa = novoAdminDaAgencia();
    expect(entrar(pessoa)).toContain('"changed": true');
    expect(papelEContatos(pessoa)).toBe("admin|1");
  });

  it("o convite da Equipe traz de volta, com o papel do convite", () => {
    const pessoa = novoAdminDaAgencia();
    vinculo(pessoa, EMPRESA, "viewer");
    expect(writeCountAs(DONO, revogar(pessoa))).toBe(1);

    sql(`select pg_sleep(0.01);
         select public.fn_accept_team_invite('${pessoa}', '${EMPRESA}', 'agent', '${DONO}', now(), now());`);
    expect(linha(pessoa)).toBe("agent|false|false|false");
  });

  it("colega da agência não reativa quem foi revogado, e o dono reativa", () => {
    const pessoa = novoAdminDaAgencia();
    entrar(pessoa);
    expect(writeCountAs(DONO, revogar(pessoa))).toBe(1);
    const reativar = `update public.user_organizations set revoked_at = null where user_id = '${pessoa}' and organization_id = '${EMPRESA}'`;

    expect(recusaDe(() => writeCountAs(COLEGA, reativar))).toContain("agencia_nao_reativa_vinculo_revogado");
    expect(linha(pessoa)).toBe("admin|true|true|false");
    expect(writeCountAs(DONO, reativar)).toBe(1);
    expect(linha(pessoa)).toBe("admin|false|true|false");
  });

  it("colega da agência ainda reativa quem não veio dela", () => {
    const atendente = novaPessoa();
    vinculo(atendente, EMPRESA, "agent");
    expect(writeCountAs(COLEGA, revogar(atendente))).toBe(1);
    expect(
      writeCountAs(COLEGA, `update public.user_organizations set revoked_at = null where user_id = '${atendente}' and organization_id = '${EMPRESA}'`),
    ).toBe(1);
  });
});

describe("deixar de ser admin ativo da agência encerra os vínculos nos clientes", () => {
  it("revogado na agência perde a empresa do cliente, e deixa rastro nela", () => {
    const pessoa = novoAdminDaAgencia();
    entrar(pessoa);
    expect(papelEContatos(pessoa)).toBe("admin|1");

    expect(writeCountAs(CHEFE, revogar(pessoa, AGENCIA))).toBe(1);

    expect(linha(pessoa)).toBe("admin|true|true|true");
    expect(papelEContatos(pessoa)).toBe("nenhum|0");
    expect(
      lastLine(
        sql(`select count(*) from public.api_audit_log
              where organization_id = '${EMPRESA}' and action = 'agencia.vinculo_encerrado'
                and metadata->>'target_user_id' = '${pessoa}';`),
      ),
    ).toBe("1");
    // Só ela: o dono e o colega da agência seguem como estavam.
    expect(linha(DONO)).toBe("admin|false|false|false");
    expect(linha(COLEGA)).toBe("admin|false|true|false");
  });

  it("rebaixado na agência perde a empresa do cliente", () => {
    const pessoa = novoAdminDaAgencia();
    entrar(pessoa);
    expect(
      writeCountAs(CHEFE, `update public.user_organizations set role = 'viewer' where user_id = '${pessoa}' and organization_id = '${AGENCIA}'`),
    ).toBe(1);

    expect(papelEContatos(pessoa)).toBe("nenhum|0");
    expect(linha(pessoa, AGENCIA)).toBe("viewer|false|false|false");
  });

  it("linha apagada na agência também encerra", () => {
    const pessoa = novoAdminDaAgencia();
    entrar(pessoa);
    expect(writeCountAs(CHEFE, `delete from public.user_organizations where user_id = '${pessoa}' and organization_id = '${AGENCIA}'`)).toBe(1);

    expect(linha(pessoa)).toBe("admin|true|true|true");
  });

  it("agência apagada encerra os vínculos antes de a ligação sumir", () => {
    const outra = randomUUID();
    const empresa = randomUUID();
    sql(`insert into public.organizations(id, slug, legal_name, display_name, e_agencia) values
           ('${outra}', 'a-${outra}', 'A', 'A', true), ('${empresa}', 'e-${empresa}', 'E', 'E', false);
         insert into public.agencia_empresas(agencia_id, organization_id) values ('${outra}', '${empresa}');`);
    const pessoa = novoAdminDaAgencia(outra);
    entrar(pessoa, empresa);

    sql(`delete from public.organizations where id = '${outra}';`);

    expect(linha(pessoa, empresa)).toBe("admin|true|true|true");
  });

  it("quem voltou a ser admin da agência entra de novo, sem convite", () => {
    const pessoa = novoAdminDaAgencia();
    entrar(pessoa);
    expect(writeCountAs(CHEFE, revogar(pessoa, AGENCIA))).toBe(1);
    expect(
      writeCountAs(CHEFE, `update public.user_organizations set revoked_at = null where user_id = '${pessoa}' and organization_id = '${AGENCIA}'`),
    ).toBe(1);

    expect(entrar(pessoa)).toContain('"changed": true');
    expect(linha(pessoa)).toBe("admin|false|true|false");
    expect(papelEContatos(pessoa)).toBe("admin|1");
  });

  it("a marca cai quando o vínculo volta a valer: revogação nova do dono é do dono", () => {
    const pessoa = novoAdminDaAgencia();
    entrar(pessoa);
    expect(writeCountAs(CHEFE, revogar(pessoa, AGENCIA))).toBe(1);
    expect(linha(pessoa)).toBe("admin|true|true|true");
    expect(
      writeCountAs(DONO, `update public.user_organizations set revoked_at = null where user_id = '${pessoa}' and organization_id = '${EMPRESA}'`),
    ).toBe(1);
    expect(linha(pessoa)).toBe("admin|false|true|false");
    expect(writeCountAs(DONO, revogar(pessoa))).toBe(1);
    expect(
      writeCountAs(CHEFE, `update public.user_organizations set revoked_at = null where user_id = '${pessoa}' and organization_id = '${AGENCIA}'`),
    ).toBe(1);

    expect(recusaDe(() => entrar(pessoa))).toContain("vinculo_revogado_pelo_dono");
  });

  it("a sessão não grava a marca, nem quem administra a empresa", () => {
    const pessoa = novoAdminDaAgencia();
    entrar(pessoa);
    expect(writeCountAs(DONO, revogar(pessoa))).toBe(1);
    const marcar = `update public.user_organizations set encerrado_pela_agencia = true where user_id = '${pessoa}' and organization_id = '${EMPRESA}'`;

    expect(recusaDe(() => writeCountAs(COLEGA, marcar))).toContain("via_agencia_so_pelo_servidor");
    expect(recusaDe(() => writeCountAs(DONO, marcar))).toContain("via_agencia_so_pelo_servidor");
  });

  it("desmarcar a agência não encerra os vínculos, como a rota da plataforma decidiu", () => {
    const outra = randomUUID();
    const empresa = randomUUID();
    sql(`insert into public.organizations(id, slug, legal_name, display_name, e_agencia) values
           ('${outra}', 'a-${outra}', 'A', 'A', true), ('${empresa}', 'e-${empresa}', 'E', 'E', false);
         insert into public.agencia_empresas(agencia_id, organization_id) values ('${outra}', '${empresa}');`);
    const pessoa = novoAdminDaAgencia(outra);
    entrar(pessoa, empresa);

    sql(`update public.organizations set e_agencia = false where id = '${outra}';`);

    expect(linha(pessoa, empresa)).toBe("admin|false|true|false");
  });

  it("vínculo próprio na empresa fica, e quem nunca foi admin da agência não dispara nada", () => {
    const pessoa = novoAdminDaAgencia();
    vinculo(pessoa, EMPRESA, "manager");
    expect(writeCountAs(CHEFE, revogar(pessoa, AGENCIA))).toBe(1);
    expect(linha(pessoa)).toBe("manager|false|false|false");

    const viewer = novaPessoa();
    vinculo(viewer, AGENCIA, "viewer");
    vinculo(viewer, EMPRESA, "admin", true);
    expect(writeCountAs(CHEFE, revogar(viewer, AGENCIA))).toBe(1);
    expect(linha(viewer)).toBe("admin|false|true|false");
  });
});

describe("quem entrou pela agência não age sobre o dono", () => {
  const onde = `user_id = '${DONO}' and organization_id = '${EMPRESA}'`;

  it("não revoga, não rebaixa, não apaga e não troca a linha do dono", () => {
    const novo = novaPessoa();
    const tentativas = [
      `update public.user_organizations set revoked_at = now() where ${onde}`,
      `update public.user_organizations set role = 'viewer' where ${onde}`,
      `delete from public.user_organizations where ${onde}`,
      `update public.user_organizations set user_id = '${novo}' where ${onde}`,
      `update public.user_organizations set provisional_until_handover = true where ${onde}`,
    ];
    for (const dml of tentativas) {
      expect(recusaDe(() => writeCountAs(COLEGA, dml)), dml).toContain("agencia_nao_age_sobre_o_dono");
    }
    expect(linha(DONO)).toBe("admin|false|false|false");
    expect(papelEContatos(DONO)).toBe("admin|1");
  });

  it("não vira dono tirando a própria marca", () => {
    expect(
      recusaDe(() =>
        writeCountAs(COLEGA, `update public.user_organizations set via_agencia = false where user_id = '${COLEGA}' and organization_id = '${EMPRESA}'`),
      ),
    ).toContain("via_agencia_so_pelo_servidor");
  });

  it("o resto da equipe continua ao alcance dela, e o dono alcança ela", () => {
    expect(writeCountAs(COLEGA, revogar(ATENDENTE))).toBe(1);
    expect(linha(ATENDENTE)).toBe("agent|true|false|false");

    const pessoa = novoAdminDaAgencia();
    entrar(pessoa);
    expect(writeCountAs(DONO, revogar(pessoa))).toBe(1);
  });

  it("admin de verdade continua revogando outro admin de verdade", () => {
    const outro = novaPessoa();
    vinculo(outro, EMPRESA);
    expect(writeCountAs(DONO, revogar(outro))).toBe(1);
  });

  it("o dono da plataforma segue podendo recuperar a empresa", () => {
    const socio = novaPessoa();
    vinculo(socio, EMPRESA);
    const saida = sql(`set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${PLATAFORMA}","aal":"aal2"}', false);
      with w as (${revogar(socio)} returning 1) select count(*) from w;`);
    expect(lastLine(saida)).toBe("1");
  });

  it("a remoção da agência pelo dono continua funcionando, e encerra os vínculos", () => {
    const outra = randomUUID();
    const empresa = randomUUID();
    const dono = novaPessoa();
    sql(`insert into public.organizations(id, slug, legal_name, display_name, e_agencia) values
           ('${outra}', 'a-${outra}', 'A', 'A', true), ('${empresa}', 'e-${empresa}', 'E', 'E', false);
         insert into public.agencia_empresas(agencia_id, organization_id) values ('${outra}', '${empresa}');`);
    vinculo(dono, empresa);
    const pessoa = novoAdminDaAgencia(outra);
    entrar(pessoa, empresa);

    expect(recusaDe(() => writeCountAs(pessoa, revogar(dono, empresa)))).toContain("agencia_nao_age_sobre_o_dono");
    expect(
      recusaDe(() => sql(`set role service_role; select public.fn_empresa_remover_agencia('${pessoa}', '${empresa}');`)),
    ).toContain("dono_required");

    const removeu = lastLine(sql(`set role service_role; select public.fn_empresa_remover_agencia('${dono}', '${empresa}')::text;`));
    expect(removeu).toContain('"vinculos_encerrados": 1');
    expect(linha(pessoa, empresa)).toBe("admin|true|true|false");
    expect(recusaDe(() => entrar(pessoa, empresa))).toContain("agencia_required");
  });
});

/** Os dois comandos que cercam a passada, lidos do kit: é deles que a prova fala. */
function comandoDoKit(nome: string): string {
  const m = KIT.match(new RegExp(`^${nome}="(.*)"$`, "m"));
  if (!m) throw new Error(`não achei ${nome} em _common.sh`);
  return m[1]!;
}

function argsDoPsql(): string[] {
  return ["exec", "-i", "-e", "PGOPTIONS=-c client_min_messages=warning", process.env.TEST_DB_CONTAINER!,
    "psql", "-U", "postgres", "-d", "postgres", "-q", "-c", comandoDoKit("BASELINE_FECHA_SESSOES"),
    "-f", "-", "-c", comandoDoKit("BASELINE_ABRE_SESSOES")];
}

function comoOKit(entrada: string): { status: number | null; erros: string[] } {
  const r = spawnSync("docker", argsDoPsql(), { input: entrada, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  expect(r.error, "não consegui rodar o psql no contêiner").toBeUndefined();
  return { status: r.status, erros: (r.stderr ?? "").split("\n").filter((l) => /ERROR|FATAL/.test(l)) };
}

/** O que uma sessão comum tenta durante a passada, cada tentativa com o seu desfecho. */
function tentativasDaSessao(userId: string): string[] {
  const claims = `{"sub":"${userId}","aal":"aal1"}`;
  const consultas = [
    `select count(*) from public.contacts;`,
    `select count(api_key_encrypted) from public.ai_provider_credentials;`,
    `select public.fn_is_platform_admin_full();`,
  ];
  return consultas.map((q) =>
    recusaDe(() => sql(`set role authenticated; select set_config('request.jwt.claims', '${claims}', false); ${q}`)),
  );
}

describe("a passada do kit deixa as sessões de fora", () => {
  it("ninguém usa a versão antiga no meio, passada que morre deixa fechado, e a próxima abre", async () => {
    const corpo = BASELINE.split("\n");
    const fim = corpo.findIndex((l) => /^-- ---- .* \(migration \d+\) ----/.test(l));
    expect(fim).toBeGreaterThan(0);
    const publicAntes = lastLine(sql(`select has_schema_privilege('public', 'public', 'USAGE');`));
    expect(lastLine(sql(`select has_table_privilege('authenticated', 'public.ai_provider_credentials', 'SELECT');`))).toBe("f");
    expect(lastLine(sql(`select has_function_privilege('authenticated', 'public.fn_is_platform_admin_full()', 'EXECUTE');`))).toBe("t");

    const passada = spawn("docker", argsDoPsql(), { stdio: ["pipe", "ignore", "ignore"] });
    const terminou = new Promise<void>((resolve) => passada.on("close", () => resolve()));
    passada.stdin.write(`${corpo.slice(0, fim).join("\n")}\nselect pg_sleep(600);\n`);
    passada.stdin.end();

    const marca = "query like '%pg_sleep(600)%' and pid <> pg_backend_pid()";
    try {
      const limite = Date.now() + 240_000;
      let noMeio = "0";
      while (noMeio === "0" && Date.now() < limite) {
        // `sql` trava o laço de eventos: sem esta folga o arquivo não chega ao psql.
        await new Promise((resolve) => setTimeout(resolve, 500));
        noMeio = lastLine(sql(`select count(*) from pg_stat_activity where state = 'active' and ${marca};`));
      }
      expect(noMeio, "a passada não chegou ao fim do corpo do dump").toBe("1");

      // O corpo do dump já rodou: a concessão antiga e o corpo antigo da função valem.
      expect(lastLine(sql(`select has_table_privilege('authenticated', 'public.ai_provider_credentials', 'SELECT');`))).toBe("t");
      for (const desfecho of tentativasDaSessao(DONO)) {
        expect(desfecho).toContain("permission denied for schema public");
      }
    } finally {
      sql(`select pg_terminate_backend(pid) from pg_stat_activity where ${marca};`);
      setTimeout(() => passada.kill(), 5_000).unref();
      await terminou;
    }

    for (const desfecho of tentativasDaSessao(DONO)) {
      expect(desfecho, "passada morta deixou a sessão entrar").toContain("permission denied for schema public");
    }

    const completa = comoOKit(BASELINE);
    expect(completa.status).toBe(0);
    expect(completa.erros).toEqual([]);

    expect(papelEContatos(DONO)).toBe("admin|1");
    expect(lastLine(sql(`select has_table_privilege('authenticated', 'public.ai_provider_credentials', 'SELECT');`))).toBe("f");
    expect(lastLine(sql(`select has_schema_privilege('public', 'public', 'USAGE');`))).toBe(publicAntes);
    expect(lastLine(sql(`select has_schema_privilege('service_role', 'public', 'USAGE');`))).toBe("t");
  }, 300_000);

  it("a chave de serviço segue trabalhando enquanto a passada corre", () => {
    expect(
      comoOKit(`set role service_role; select count(*) from public.organizations; reset role;`).erros,
    ).toEqual([]);
  }, 60_000);

  it("erro num comando não para a passada, e o último comando abre mesmo assim", () => {
    const { status, erros } = comoOKit(`
      create table public.lote3_antes(id int);
      select 1/0;
      create table public.lote3_depois(id int);
    `);
    expect(status).toBe(0);
    expect(erros.join("\n")).toContain("division by zero");
    expect(lastLine(sql(`select to_regclass('public.lote3_antes') is not null and to_regclass('public.lote3_depois') is not null;`))).toBe("t");
    expect(papelEContatos(DONO)).toBe("admin|1");
    sql(`drop table public.lote3_antes; drop table public.lote3_depois;`);
  }, 60_000);

  it("fora do kit, o arquivo segue concedendo o schema sozinho", () => {
    sql(`revoke usage on schema public from anon, authenticated;`);
    const r = spawnSync(
      "docker",
      ["exec", "-i", process.env.TEST_DB_CONTAINER!, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-f", "-"],
      { input: BASELINE.slice(BASELINE.indexOf("DO $passada_do_kit$"), BASELINE.indexOf("END $passada_do_kit$;") + "END $passada_do_kit$;".length), encoding: "utf8" },
    );
    expect(r.status).toBe(0);
    expect(lastLine(sql(`select has_schema_privilege('authenticated', 'public', 'USAGE') and has_schema_privilege('anon', 'public', 'USAGE');`))).toBe("t");
  }, 60_000);
});

describe("cópia e preenchimento antigos rodam uma vez só", () => {
  const ETAPA_2 = "e1000000-3333-4000-8000-000000000001";
  const AGENTE_X = "e1000000-4444-4000-8000-000000000001";
  const AGENTE_Z = "e1000000-4444-4000-8000-000000000002";
  const VERSAO_X = "e1000000-5555-4000-8000-000000000001";
  const VERSAO_X2 = "e1000000-5555-4000-8000-000000000002";
  const VERSAO_Z = "e1000000-5555-4000-8000-000000000003";
  const FONTE = "e1000000-6666-4000-8000-000000000001";
  const META = `MetaEtapa:${GOV_STAGE}`;
  const GOOGLE = `Etapa:${ETAPA_2}`;

  function regra(evento: string): string {
    const r = sql(`select enabled from public.ad_event_rules where organization_id = '${GOV_ORG}' and event_name = '${evento}';`);
    return r === "" ? "ausente" : r;
  }

  function escopo(versao: string): string {
    return lastLine(
      sql(`select pipeline_ids::text || '|' || knowledge_source_ids::text from public.ai_agent_versions where id = '${versao}';`),
    );
  }

  it("na execução que cria, copia e preenche; na seguinte, não desfaz o que o gestor fechou", () => {
    // Banco de antes da 0125, da 0181 e da 9922: sem as colunas e sem a marca.
    sql(`
      insert into public.crm_stages(id, organization_id, pipeline_id, name, slug, position)
        values ('${ETAPA_2}', '${GOV_ORG}', '${GOV_PIPELINE}', 'Etapa dois', 'etapa-dois', 99);
      insert into public.meta_ads_conversion_rules(organization_id, stage_id, event_name, meta_event)
        values ('${GOV_ORG}', '${GOV_STAGE}', '${META}', 'LeadSubmitted');
      insert into public.google_ads_conversion_rules(organization_id, stage_id, event_name, label, google_action_id)
        values ('${GOV_ORG}', '${ETAPA_2}', '${GOOGLE}', 'Etapa dois', '123');
      comment on table public.meta_ads_conversion_rules is null;
      comment on table public.google_ads_conversion_rules is null;

      insert into public.ai_agents (id, organization_id, name, system_prompt, kind, is_default) values
        ('${AGENTE_X}', '${GOV_ORG}', 'Agente X', 'p', 'mcp_agent', false),
        ('${AGENTE_Z}', '${GOV_ORG}', 'Agente Z', 'p', 'mcp_agent', false);
      insert into public.ai_agent_versions (id, organization_id, agent_id, version_number, system_prompt, provider, model, status, published_at) values
        ('${VERSAO_X}', '${GOV_ORG}', '${AGENTE_X}', 1, 'x', 'anthropic', 'm', 'published', now()),
        ('${VERSAO_Z}', '${GOV_ORG}', '${AGENTE_Z}', 1, 'z', 'anthropic', 'm', 'published', now());
      insert into public.crm_lead_activities (organization_id, lead_id, source_module, type, actor_kind, actor_agent_id, evidence)
        values ('${GOV_ORG}', '${GOV_LEAD}', 'crm', 'note', 'ai', '${AGENTE_X}', '{"trace_ids":["ficticio"]}');
      insert into public.ai_knowledge_sources (id, organization_id, agent_id, source_type, name, status, is_active)
        values ('${FONTE}', '${GOV_ORG}', '${AGENTE_X}', 'documento', 'Material fictício', 'ready', true);
      alter table public.ai_agent_versions drop column pipeline_ids, drop column knowledge_source_ids;
    `);

    const primeira = comoOKit(BASELINE);
    expect(primeira.status).toBe(0);
    expect(primeira.erros).toEqual([]);

    expect(regra(META)).toBe("t");
    expect(regra(GOOGLE)).toBe("t");
    expect(escopo(VERSAO_X)).toBe(`{${GOV_PIPELINE}}|{${FONTE}}`);
    expect(escopo(VERSAO_Z), "agente sem histórico nasce fechado").toBe("{}|{}");

    // O gestor exclui uma regra e desliga a outra. Um membro registra atividade do
    // agente que está fechado, e o agente X ganha rascunho fechado.
    sql(`
      delete from public.ad_event_rules where organization_id = '${GOV_ORG}' and event_name = '${META}';
      update public.ad_event_rules set enabled = false where organization_id = '${GOV_ORG}' and event_name = '${GOOGLE}';
      insert into public.ad_event_rules(organization_id, name, trigger, stage_id, event_name, meta_enabled, meta_event)
        values ('${GOV_ORG}', 'Nova', 'etapa', '${GOV_STAGE}', 'Regra:${ETAPA_2}', true, 'LeadSubmitted');
      insert into public.crm_lead_activities (organization_id, lead_id, source_module, type, actor_kind, actor_agent_id, evidence)
        values ('${GOV_ORG}', '${GOV_LEAD}', 'crm', 'note', 'ai', '${AGENTE_Z}', '{"trace_ids":["ficticio"]}');
      insert into public.ai_knowledge_sources (organization_id, agent_id, source_type, name, status, is_active)
        values ('${GOV_ORG}', '${AGENTE_Z}', 'documento', 'Outro material', 'ready', true);
      insert into public.ai_agent_versions (id, organization_id, agent_id, version_number, system_prompt, provider, model)
        values ('${VERSAO_X2}', '${GOV_ORG}', '${AGENTE_X}', 2, 'x', 'anthropic', 'm');
    `);

    const segunda = comoOKit(BASELINE);
    expect(segunda.status).toBe(0);
    expect(segunda.erros).toEqual([]);

    expect(regra(META), "regra excluída voltou").toBe("ausente");
    expect(regra(GOOGLE), "regra editada foi sobrescrita").toBe("f");
    expect(regra(`Regra:${ETAPA_2}`), "regra criada na tela nova sumiu").toBe("t");
    expect(escopo(VERSAO_Z), "escopo fechado de versão publicada reabriu").toBe("{}|{}");
    expect(escopo(VERSAO_X2), "rascunho fechado reabriu").toBe("{}|{}");
    expect(escopo(VERSAO_X), "o escopo que já existia mudou").toBe(`{${GOV_PIPELINE}}|{${FONTE}}`);
  }, 600_000);
});
