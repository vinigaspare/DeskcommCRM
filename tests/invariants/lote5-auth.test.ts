/**
 * Lote 5 de segurança, frente de autenticação (migration 9966), medido no banco.
 *
 * 1. `fn_callback_write_allowed`: o retorno de OAuth reconfere, no momento da
 *    volta, que quem iniciou ainda é membro com o papel exigido, ou está em
 *    acompanhamento de suporte pleno e válido. A guarda de suporte de antes
 *    continua valendo por dentro.
 * 2. `fn_provisionar_empresa_do_cadastro`: a empresa do cadastro e o vínculo
 *    admin nascem numa transação só, sob trava por conta. Dois pedidos da mesma
 *    conta ao mesmo tempo criam UMA empresa.
 * As duas só executam como service_role.
 */
import { spawn } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

const ORG_A = "fa500000-0000-4000-8000-00000000000a";
const ORG_B = "fa500000-0000-4000-8000-00000000000b";
const ADMIN = "fa500000-1111-4000-8000-000000000001";
const AGENTE = "fa500000-1111-4000-8000-000000000002";
const LEITOR = "fa500000-1111-4000-8000-000000000003";
const SAIU = "fa500000-1111-4000-8000-000000000004";
const DONO_PLATAFORMA = "fa500000-1111-4000-8000-000000000005";
const SUPORTE = "fa500000-1111-4000-8000-000000000006";
const SESSAO_SUPORTE = "fa500000-2222-4000-8000-000000000001";
const CADASTRO = "fa500000-1111-4000-8000-000000000007";
const CORRIDA = "fa500000-1111-4000-8000-000000000008";
const TODOS = [ADMIN, AGENTE, LEITOR, SAIU, DONO_PLATAFORMA, SUPORTE, CADASTRO, CORRIDA];

const seed = `begin;
insert into auth.users(id,email) values
 ('${ADMIN}','admin@lote5-auth.invariant.test'),('${AGENTE}','agente@lote5-auth.invariant.test'),
 ('${LEITOR}','leitor@lote5-auth.invariant.test'),('${SAIU}','saiu@lote5-auth.invariant.test'),
 ('${DONO_PLATAFORMA}','plataforma@lote5-auth.invariant.test'),('${SUPORTE}','suporte@lote5-auth.invariant.test');
insert into auth.sessions(id,user_id,aal) values('${SESSAO_SUPORTE}','${SUPORTE}','aal1');
insert into organizations(id,slug,display_name,legal_name) values
 ('${ORG_A}','lote5-auth-a','A','A'),('${ORG_B}','lote5-auth-b','B','B');
insert into user_organizations(organization_id,user_id,role,accepted_at,revoked_at) values
 ('${ORG_A}','${ADMIN}','admin',now(),null),('${ORG_A}','${AGENTE}','agent',now(),null),
 ('${ORG_A}','${LEITOR}','viewer',now(),null),('${ORG_A}','${SAIU}','admin',now(),now()),
 ('${ORG_A}','${DONO_PLATAFORMA}','viewer',now(),null),('${ORG_A}','${SUPORTE}','admin',now(),null);
insert into platform_admins(user_id,granted_by,scope,mfa_required,reason) values
 ('${DONO_PLATAFORMA}','${DONO_PLATAFORMA}','full',false,'Invariante lote 5'),
 ('${SUPORTE}','${SUPORTE}','full',false,'Invariante lote 5');`;

const assert = (condicao: string) =>
  `do $$ begin if (${condicao}) is distinct from true then raise exception 'assertion failed: %', ${JSON.stringify(condicao).replaceAll("'", "''").replace(/^"|"$/g, "'")}; end if; end $$;`;
function prove(corpo: string) {
  expect(sql(`${seed}\n${corpo}\nrollback; select 'proved';`)).toContain("proved");
}
const pode = (org: string, ator: string, papel: string) =>
  `fn_callback_write_allowed('${org}','${ator}',null,'${papel}',false)`;
const iniciarSuporte = (modo = "full") =>
  `select fn_start_support('${SUPORTE}','${SESSAO_SUPORTE}','${ORG_B}','${ORG_A}','${modo}',3600);`;

afterAll(() => {
  sql(`delete from organizations where created_by in (${TODOS.map((u) => `'${u}'`).join(",")});
       delete from auth.users where id in (${TODOS.map((u) => `'${u}'`).join(",")});`);
});

describe("retorno de OAuth reconfere o vínculo de quem iniciou", () => {
  it("membro ativo passa com papel suficiente e é recusado abaixo dele", () =>
    prove(`
      ${assert(pode(ORG_A, ADMIN, "admin"))}
      ${assert(`not ${pode(ORG_A, AGENTE, "admin")}`)}
      ${assert(pode(ORG_A, AGENTE, "agent"))}
      ${assert(pode(ORG_A, AGENTE, "viewer"))}
      ${assert(`not ${pode(ORG_A, LEITOR, "agent")}`)}
      ${assert(`not ${pode(ORG_A, AGENTE, "manager")}`)}
    `));

  it("quem saiu da equipe entre a ida e a volta é recusado", () =>
    prove(`
      ${assert(`not ${pode(ORG_A, SAIU, "admin")}`)}
      ${assert(`not ${pode(ORG_A, SAIU, "viewer")}`)}
      update user_organizations set revoked_at = now() where user_id = '${ADMIN}' and organization_id = '${ORG_A}';
      ${assert(`not ${pode(ORG_A, ADMIN, "admin")}`)}
    `));

  it("papel rebaixado entre a ida e a volta é recusado", () =>
    prove(`
      update user_organizations set role = 'agent' where user_id = '${ADMIN}' and organization_id = '${ORG_A}';
      ${assert(`not ${pode(ORG_A, ADMIN, "admin")}`)}
      ${assert(pode(ORG_A, ADMIN, "agent"))}
    `));

  it("membro de outra empresa, ator ausente e papel desconhecido não passam", () =>
    prove(`
      ${assert(`not ${pode(ORG_B, ADMIN, "viewer")}`)}
      ${assert(`not fn_callback_write_allowed('${ORG_A}', null, null, 'viewer', false)`)}
      ${assert(`not ${pode(ORG_A, ADMIN, "dono")}`)}
    `));

  it("admin da plataforma com vínculo de leitor passa só onde o início aceitava", () =>
    prove(`
      ${assert(`not fn_callback_write_allowed('${ORG_A}','${DONO_PLATAFORMA}',null,'admin',false)`)}
      ${assert(`fn_callback_write_allowed('${ORG_A}','${DONO_PLATAFORMA}',null,'admin',true)`)}
      ${assert(`not fn_callback_write_allowed('${ORG_B}','${DONO_PLATAFORMA}',null,'admin',true)`)}
      update platform_admins set revoked_at = now() where user_id = '${DONO_PLATAFORMA}';
      ${assert(`not fn_callback_write_allowed('${ORG_A}','${DONO_PLATAFORMA}',null,'admin',true)`)}
    `));

  it("acompanhamento de suporte pleno passa sem vínculo; leitura e prazo vencido não", () =>
    prove(`
      ${assert(`not fn_callback_write_allowed('${ORG_B}','${SUPORTE}','${SESSAO_SUPORTE}','admin',false)`)}
      ${iniciarSuporte("full")}
      ${assert(`fn_callback_write_allowed('${ORG_B}','${SUPORTE}','${SESSAO_SUPORTE}','admin',false)`)}
      update platform_support_sessions set expires_at = now() - interval '1 second' where actor_user_id = '${SUPORTE}';
      ${assert(`not fn_callback_write_allowed('${ORG_B}','${SUPORTE}','${SESSAO_SUPORTE}','admin',false)`)}
    `));

  it("acompanhamento só de leitura segue recusado pela guarda antiga, mesmo para membro", () =>
    prove(`
      insert into user_organizations(organization_id,user_id,role,accepted_at) values('${ORG_B}','${SUPORTE}','admin',now());
      ${iniciarSuporte("support_readonly")}
      ${assert(`not fn_callback_write_allowed('${ORG_B}','${SUPORTE}','${SESSAO_SUPORTE}','viewer',false)`)}
    `));

  it("só o servidor executa", () => {
    const sig = "public.fn_callback_write_allowed(uuid,uuid,uuid,text,boolean)";
    expect(
      sql(`select has_function_privilege('anon','${sig}','execute') or has_function_privilege('authenticated','${sig}','execute');`),
    ).toBe("f");
    expect(sql(`select has_function_privilege('service_role','${sig}','execute');`)).toBe("t");
  });
});

describe("a empresa do cadastro nasce sob trava", () => {
  beforeAll(() => {
    sql(`insert into auth.users(id,email) values
      ('${CADASTRO}','cadastro@lote5-auth.invariant.test'),('${CORRIDA}','corrida@lote5-auth.invariant.test')
      on conflict (id) do nothing;`);
  });

  it("cria empresa e vínculo admin; a segunda chamada devolve a mesma empresa", () => {
    const primeira = sql(
      `select fn_provisionar_empresa_do_cadastro('${CADASTRO}','Clínica Sintética','clinica-sintetica-lote5','{"interface_nova":true}'::jsonb);`,
    );
    const lida = JSON.parse(primeira) as { organization_id: string; provisioned: boolean };
    expect(lida.provisioned).toBe(true);
    const segunda = JSON.parse(
      sql(`select fn_provisionar_empresa_do_cadastro('${CADASTRO}','Outro nome','outro-slug-lote5','{}'::jsonb);`),
    ) as { organization_id: string; provisioned: boolean };
    expect(segunda).toEqual({ organization_id: lida.organization_id, provisioned: false });
    expect(
      sql(`select count(*) || '|' || string_agg(role, ',') from user_organizations where user_id='${CADASTRO}' and revoked_at is null;`),
    ).toBe("1|admin");
    expect(
      sql(`select display_name || '|' || status || '|' || (settings->>'interface_nova') from organizations where id='${lida.organization_id}';`),
    ).toBe("Clínica Sintética|active|true");
  });

  it("slug ocupado ganha sufixo; nome fora do piso é recusado", () =>
    prove(`
      insert into organizations(slug,display_name,legal_name) values('slug-ocupado-lote5','X','X');
      select fn_provisionar_empresa_do_cadastro('${SAIU}','Nova','slug-ocupado-lote5','{}'::jsonb);
      ${assert(`(select o.slug from organizations o join user_organizations m on m.organization_id=o.id
                  where m.user_id='${SAIU}' and m.revoked_at is null and m.role='admin') like 'slug-ocupado-lote5-%'`)}
      do $$ begin
        begin perform fn_provisionar_empresa_do_cadastro('${LEITOR}',' x ','x','{}'::jsonb);
          raise exception 'nome curto passou';
        exception when invalid_parameter_value then null; end;
      end $$;
    `));

  it("dois pedidos da mesma conta ao mesmo tempo criam uma empresa só", async () => {
    const container = process.env.TEST_DB_CONTAINER;
    if (!container) throw new Error("rode via pnpm test:db");
    const abrir = () =>
      spawn("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1", "-f", "-"]);
    const acompanhar = (p: ReturnType<typeof abrir>) => {
      let saida = "",
        erro = "";
      p.stdout.on("data", (s) => {
        saida += s.toString();
      });
      p.stderr.on("data", (s) => {
        erro += s.toString();
      });
      const fim = new Promise<string>((resolve, reject) => {
        p.once("error", reject);
        p.once("close", (code) => (code === 0 ? resolve(saida.trim()) : reject(new Error(`psql ${code}: ${erro}`))));
      });
      void fim.catch(() => {});
      return { fim, saida: () => saida };
    };
    const chamada = `select fn_provisionar_empresa_do_cadastro('${CORRIDA}','Corrida Sintética','corrida-sintetica-lote5','{}'::jsonb)->>'provisioned';`;
    const a = abrir(),
      um = acompanhar(a);
    const b = abrir(),
      dois = acompanhar(b);
    try {
      a.stdin.write(`begin; ${chamada}\n\\echo PRIMEIRO_CRIOU\n`);
      await expect.poll(um.saida, { timeout: 15_000, interval: 50 }).toContain("PRIMEIRO_CRIOU");
      b.stdin.end(`set application_name='lote5-auth-provisiona-corrida'; ${chamada}`);
      // O segundo pedido espera a trava do primeiro, que ainda não confirmou.
      await expect
        .poll(
          () =>
            sql(
              "select count(*) from pg_stat_activity where application_name='lote5-auth-provisiona-corrida' and wait_event_type='Lock'",
            ),
          { timeout: 15_000, interval: 50 },
        )
        .toBe("1");
      a.stdin.end("commit;\n");
      const [primeira, segunda] = await Promise.all([um.fim, dois.fim]);
      expect(primeira.split("\n")[0]).toBe("true");
      expect(segunda).toBe("false");
      expect(sql(`select count(*) from organizations where created_by='${CORRIDA}';`)).toBe("1");
      expect(sql(`select count(*) from user_organizations where user_id='${CORRIDA}';`)).toBe("1");
    } finally {
      if (!a.stdin.writableEnded) a.stdin.end("rollback;\n");
      if (!b.stdin.writableEnded) b.stdin.end();
      await Promise.allSettled([um.fim, dois.fim]);
    }
  }, 60_000);

  it("só o servidor executa", () => {
    const sig = "public.fn_provisionar_empresa_do_cadastro(uuid,text,text,jsonb)";
    expect(
      sql(`select has_function_privilege('anon','${sig}','execute') or has_function_privilege('authenticated','${sig}','execute');`),
    ).toBe("f");
    expect(sql(`select has_function_privilege('service_role','${sig}','execute');`)).toBe("t");
  });
});
