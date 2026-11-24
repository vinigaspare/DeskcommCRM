import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * Migration 9975 — o escopo de leitura do negócio é avaliado UMA VEZ por
 * consulta, não uma vez por linha.
 *
 * `crm_leads_select` chamava `fn_can_view_lead(organization_id, owner_user_id)` em
 * toda linha candidata, e o quadro por coluna precisa CONTAR cada etapa de um
 * funil com até 17 mil negócios. A forma nova é a da 0726 (conversas): o escopo
 * da sessão vira conjunto (`fn_lead_scope()`) e a linha só é comparada com ele.
 *
 * Este arquivo prende as duas pontas, como o irmão
 * `escopo-da-conversa-avaliado-uma-vez.test.ts`:
 *
 *  1. a VISIBILIDADE é idêntica à de `fn_can_view_lead`, pessoa por pessoa, em
 *     cada modo de visibilidade (ela continua sendo a régua das escritas e das
 *     tabelas filhas; se as duas escadas divergirem, este teste fica vermelho);
 *  2. o CUSTO não é por linha: o plano não chama `fn_can_view_lead` e contar
 *     milhares de negócios cabe num teto curto.
 *
 * Namespace 9975xxxx (cada invariante roda em banco próprio).
 */

const ORG_GRANDE = "99750000-0000-4000-8000-000000000001"; // settings {} (padrão)
const ORG_ALL = "99750000-0000-4000-8000-000000000002"; // visibility_mode = 'all'
const ORG_OWN = "99750000-0000-4000-8000-000000000003"; // visibility_mode = 'own'
const ORG_LIXO = "99750000-0000-4000-8000-000000000004"; // visibility_mode inválido
const ORGS = [ORG_GRANDE, ORG_ALL, ORG_OWN, ORG_LIXO];

const AGENTE = "99751111-0000-4000-8000-000000000001";
const OBSERVADOR = "99751111-0000-4000-8000-000000000002";
const GERENTE = "99751111-0000-4000-8000-000000000003";
const DONO = "99751111-0000-4000-8000-000000000004";
const FORASTEIRO = "99751111-0000-4000-8000-000000000005";
const PLATAFORMA = "99751111-0000-4000-8000-000000000006";

/** O tamanho do funil grande: o bastante para o custo por linha aparecer. */
const NEGOCIOS_DO_FUNIL = 4000;

/** Teto da contagem do funil grande como atendente, em ms. */
const TETO_MS = 400;

const pipelineDe = (i: number) => `99752222-0000-4000-8000-00000000000${i}`;
const etapaDe = (i: number) => `99753333-0000-4000-8000-00000000000${i}`;

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG_GRANDE}', 's9975-grande', 'S9975 Grande', 'S9975 Grande', '{}'::jsonb),
      ('${ORG_ALL}',    's9975-tudo',   'S9975 Tudo',   'S9975 Tudo',   '{"visibility_mode":"all"}'::jsonb),
      ('${ORG_OWN}',    's9975-proprio','S9975 Proprio','S9975 Proprio','{"visibility_mode":"own"}'::jsonb),
      ('${ORG_LIXO}',   's9975-lixo',   'S9975 Lixo',   'S9975 Lixo',   '{"visibility_mode":"lixo"}'::jsonb)
    on conflict (id) do nothing;

    insert into auth.users (id, email) values
      ('${AGENTE}',     'agente@s9975.test'),
      ('${OBSERVADOR}', 'observador@s9975.test'),
      ('${GERENTE}',    'gerente@s9975.test'),
      ('${DONO}',       'dono@s9975.test'),
      ('${FORASTEIRO}', 'forasteiro@s9975.test'),
      ('${PLATAFORMA}', 'plataforma@s9975.test')
    on conflict (id) do nothing;

    insert into public.user_organizations (user_id, organization_id, role)
    select u.uid, o.oid, u.papel
      from (values
        ('${AGENTE}'::uuid, 'agent'),
        ('${OBSERVADOR}'::uuid, 'viewer'),
        ('${GERENTE}'::uuid, 'manager'),
        ('${DONO}'::uuid, 'admin')
      ) as u(uid, papel)
      cross join (values ${ORGS.map((o) => `('${o}'::uuid)`).join(", ")}) as o(oid)
    on conflict do nothing;

    insert into public.platform_admins (user_id, granted_by, scope, mfa_required, reason)
    values ('${PLATAFORMA}', '${DONO}', 'full', false, 'fixture do invariante 9975')
    on conflict (user_id) do nothing;

    insert into public.crm_pipelines (id, organization_id, name, slug) values
      ${ORGS.map((o, i) => `('${pipelineDe(i)}', '${o}', 'Funil ${i}', 's9975-funil-${i}')`).join(",\n      ")}
    on conflict (id) do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ${ORGS.map((o, i) => `('${etapaDe(i)}', '${o}', '${pipelineDe(i)}', 'Novo', 'novo', 1000)`).join(",\n      ")}
    on conflict (id) do nothing;

    -- O funil grande: metade do agente, um décimo sem dono, o resto do dono.
    -- As outras organizações: 1 do agente, 1 do dono, 1 sem dono.
    insert into public.crm_leads (organization_id, pipeline_id, stage_id, title, owner_user_id, position_in_stage)
    select o.org, o.pipe, o.etapa, 'Negócio ' || g.i,
           case
             when o.grande and g.i % 10 = 0 then null
             when o.grande and g.i % 2 = 0 then '${AGENTE}'::uuid
             when o.grande then '${DONO}'::uuid
             when g.i = 1 then '${AGENTE}'::uuid
             when g.i = 2 then '${DONO}'::uuid
             else null
           end,
           g.i * 1000
      from (values
        ${ORGS.map(
          (o, i) =>
            `('${o}'::uuid, '${pipelineDe(i)}'::uuid, '${etapaDe(i)}'::uuid, ${i === 0}, ${i === 0 ? NEGOCIOS_DO_FUNIL : 3})`,
        ).join(",\n        ")}
      ) as o(org, pipe, etapa, grande, total)
      cross join lateral generate_series(1, o.total) as g(i);
  `);
});

function visiveisPelaPolicy(userId: string): string {
  return sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
    select coalesce(md5(string_agg(id::text, ',' order by id)), '-') || ':' || count(*)
      from public.crm_leads where organization_id in (${ORGS.map((o) => `'${o}'`).join(",")});
  `)
    .split("\n")
    .pop() as string;
}

function visiveisPelaFuncao(userId: string): string {
  return sql(`
    select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
    select coalesce(md5(string_agg(id::text, ',' order by id)), '-') || ':' || count(*)
      from public.crm_leads
     where organization_id in (${ORGS.map((o) => `'${o}'`).join(",")})
       and public.fn_can_view_lead(organization_id, owner_user_id);
  `)
    .split("\n")
    .pop() as string;
}

function contarPelaPolicy(userId: string): number {
  return Number(
    sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
      select count(*) from public.crm_leads
       where organization_id in (${ORGS.map((o) => `'${o}'`).join(",")});
    `)
      .split("\n")
      .pop(),
  );
}

function planoDaContagem(userId: string): { texto: string; execucaoMs: number } {
  const saida = sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
    explain (analyze, format json, costs off)
      select stage_id, count(*) from public.crm_leads
       where pipeline_id = '${pipelineDe(0)}' group by stage_id;
  `);
  const json = JSON.parse(saida.slice(saida.indexOf("["))) as Array<Record<string, unknown>>;
  return {
    texto: JSON.stringify(json),
    execucaoMs: Number(json[0]?.["Execution Time"] ?? Number.NaN),
  };
}

describe("9975 — escopo do negócio avaliado uma vez, não por linha", () => {
  // O lado da FUNÇÃO é a régua antiga, por linha: seis pessoas × 4.009 negócios
  // custam dezenas de segundos numa máquina ocupada. O teto é do caso, não do
  // produto (o custo do produto é o que os casos de plano e de tempo medem).
  it("⭐ a policy e a fn_can_view_lead concordam pessoa por pessoa", () => {
    for (const usuario of [AGENTE, OBSERVADOR, GERENTE, DONO, FORASTEIRO, PLATAFORMA]) {
      expect([usuario, visiveisPelaPolicy(usuario)]).toEqual([
        usuario,
        visiveisPelaFuncao(usuario),
      ]);
    }
  }, 180_000);

  it("pina a escada em números (agente, papéis de leitura, forasteiro, plataforma)", () => {
    // Funil grande (padrão own_and_unassigned): 2.000 do agente (pares que não são
    // múltiplos de 10: 1.600) + 400 sem dono. Nas três outras: 'all' vê 3, 'own' e
    // 'lixo' só o próprio (1 cada).
    const doAgente = NEGOCIOS_DO_FUNIL / 2 - NEGOCIOS_DO_FUNIL / 10;
    const semDono = NEGOCIOS_DO_FUNIL / 10;
    expect(contarPelaPolicy(AGENTE)).toBe(doAgente + semDono + 3 + 1 + 1);
    const todos = NEGOCIOS_DO_FUNIL + 9;
    expect(contarPelaPolicy(OBSERVADOR)).toBe(todos);
    expect(contarPelaPolicy(GERENTE)).toBe(todos);
    expect(contarPelaPolicy(DONO)).toBe(todos);
    expect(contarPelaPolicy(FORASTEIRO)).toBe(0);
    expect(contarPelaPolicy(PLATAFORMA)).toBe(todos);
  });

  it("o plano da contagem por etapa não chama fn_can_view_lead", () => {
    const { texto } = planoDaContagem(AGENTE);
    expect(texto).not.toContain("fn_can_view_lead");
    expect(texto).toContain("fn_lead_scope");
  });

  it(`conta ${NEGOCIOS_DO_FUNIL} negócios por etapa como atendente sem pagar por linha (teto ${TETO_MS} ms)`, () => {
    const tempos = [0, 1, 2].map(() => planoDaContagem(AGENTE).execucaoMs);
    const melhor = Math.min(...tempos);
    expect(Number.isFinite(melhor)).toBe(true);
    expect(melhor, `tempos medidos: ${tempos.join(", ")} ms`).toBeLessThan(TETO_MS);
  });

  it("CONTROLE: a mesma contagem pela regra por linha é mais cara (a régua mede o que diz)", () => {
    // Sem este controle, um teto folgado demais passaria com a policy antiga.
    const saida = sql(`
      select set_config('request.jwt.claims', '{"sub":"${AGENTE}"}', false);
      explain (analyze, format json, costs off)
        select count(*) from public.crm_leads
         where pipeline_id = '${pipelineDe(0)}'
           and public.fn_can_view_lead(organization_id, owner_user_id);
    `);
    const porLinha = Number(
      (JSON.parse(saida.slice(saida.indexOf("["))) as Array<Record<string, unknown>>)[0]?.[
        "Execution Time"
      ],
    );
    const porConsulta = Math.min(...[0, 1, 2].map(() => planoDaContagem(AGENTE).execucaoMs));
    expect(porLinha, `por linha ${porLinha} ms, por consulta ${porConsulta} ms`).toBeGreaterThan(
      porConsulta * 3,
    );
  });
});
