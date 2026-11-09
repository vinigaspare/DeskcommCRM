import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * RESÍDUOS DA AUDITORIA: PAPEL, SEGUNDO FATOR E REAPLICAÇÃO (migration 9944).
 *
 * - A fonte de captação (token do endereço público, cifrado do segredo) e as
 *   execuções de automação são de gerente pela REST, como nas telas e nas rotas.
 * - TRUNCATE sai de `event_log` e `webhook_events_log` nos papéis do PostgREST.
 * - O atendente acrescenta resumo da IA só na conversa dele ou sem dono, e a sessão
 *   não grava nem mexe na marca de histórico importado de uma mensagem.
 * - As `security definer` que a sessão chama e que gravam fazem a pergunta da
 *   policy restritiva `mfa_provada`.
 * - Reaplicar o baseline não troca a versão final dessas funções por uma antiga.
 *
 * Cada recusa traz ao lado o caminho legítimo aberto.
 */
const ORG = "f3000000-0000-4000-8000-000000000001";
const LEITOR = "f3000000-1111-4000-8000-000000000001";
const ATENDENTE = "f3000000-1111-4000-8000-000000000002";
const COLEGA = "f3000000-1111-4000-8000-000000000003";
const GERENTE = "f3000000-1111-4000-8000-000000000004";
const COM_FATOR = "f3000000-1111-4000-8000-000000000005";
const SEM_FATOR = "f3000000-1111-4000-8000-000000000006";

const CANAL = "f3000000-2222-4000-8000-000000000001";
const CONTATO_DELE = "f3000000-3333-4000-8000-000000000001";
const CONTATO_DO_COLEGA = "f3000000-3333-4000-8000-000000000002";
const CONTATO_SEM_DONO = "f3000000-3333-4000-8000-000000000003";
const CONVERSA_DELE = "f3000000-4444-4000-8000-000000000001";
const CONVERSA_DO_COLEGA = "f3000000-4444-4000-8000-000000000002";
const CONVERSA_SEM_DONO = "f3000000-4444-4000-8000-000000000003";
const FUNIL = "f3000000-5555-4000-8000-000000000001";
const ETAPA = "f3000000-5555-4000-8000-000000000002";
const FONTE = "f3000000-6666-4000-8000-000000000001";
const REGRA = "f3000000-6666-4000-8000-000000000002";
const EXECUCAO = "f3000000-6666-4000-8000-000000000003";
const FATOR = "f3000000-7777-4000-8000-000000000001";
const SESSAO_DO_TOKEN = "f3000000-7777-4000-8000-000000000002";
const IMPORTADA = "f3000000-8888-4000-8000-000000000001";

const BASELINE = readFileSync(join(process.cwd(), "supabase", "baseline.sql"), "utf8");

/** Saída do psql sem as etiquetas de comando (BEGIN, SET, ROLLBACK...). */
function ultimaLinhaDeDado(saida: string): string {
  const linhas = saida
    .split("\n")
    .filter(
      (l) =>
        l !== "" &&
        !/^(BEGIN|SET|ROLLBACK|COMMIT|CREATE FUNCTION|INSERT \d+ \d+|UPDATE \d+)$/.test(l),
    );
  const ultima = linhas[linhas.length - 1];
  if (ultima === undefined) throw new Error(`saída vazia: ${saida}`);
  return ultima;
}

/** Roda como a sessão da pessoa, dentro de uma transação desfeita no fim. */
function como(usuario: string, corpo: string, claims: Record<string, string> = {}): string {
  const jwt = JSON.stringify({ sub: usuario, ...claims });
  return ultimaLinhaDeDado(
    sql(`
      begin;
      set local role authenticated;
      select 'jwt|' || set_config('request.jwt.claims', '${jwt}', true);
      ${corpo}
      rollback;
    `),
  );
}

function erro(fn: () => unknown): string {
  try {
    fn();
    return "";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

function contarComo(usuario: string, consulta: string): number {
  return Number(como(usuario, consulta));
}

beforeAll(() => {
  const pessoas: Array<[string, string]> = [
    [LEITOR, "viewer"],
    [ATENDENTE, "agent"],
    [COLEGA, "agent"],
    [GERENTE, "manager"],
    [COM_FATOR, "admin"],
    [SEM_FATOR, "admin"],
  ];
  sql(`
    insert into auth.users (id, email) values
      ${pessoas.map(([id], i) => `('${id}', 'residuos-grants-${i}@invariant.test')`).join(",\n      ")}
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings)
      values ('${ORG}', 'residuos-grants', 'Resíduos Grants', 'Resíduos Grants', '{"visibility_mode":"all"}');
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ${pessoas.map(([id, papel]) => `('${id}', '${ORG}', '${papel}', now())`).join(",\n      ")};
    insert into auth.mfa_factors (id, user_id, status, factor_type) values ('${FATOR}', '${COM_FATOR}', 'verified', 'totp');

    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${CANAL}', '${ORG}', 'residuos-grants', '\\x00'::bytea);
    insert into public.contacts (id, organization_id, display_name) values
      ('${CONTATO_DELE}', '${ORG}', 'Contato dele'),
      ('${CONTATO_DO_COLEGA}', '${ORG}', 'Contato do colega'),
      ('${CONTATO_SEM_DONO}', '${ORG}', 'Contato sem dono');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id, assignee_kind) values
      ('${CONVERSA_DELE}', '${ORG}', '${CONTATO_DELE}', '${CANAL}', 'open', '${ATENDENTE}', 'user'),
      ('${CONVERSA_DO_COLEGA}', '${ORG}', '${CONTATO_DO_COLEGA}', '${CANAL}', 'open', '${COLEGA}', 'user'),
      ('${CONVERSA_SEM_DONO}', '${ORG}', '${CONTATO_SEM_DONO}', '${CANAL}', 'open', null, null);

    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${FUNIL}', '${ORG}', 'Funil', 'residuos-grants');
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
      values ('${ETAPA}', '${ORG}', '${FUNIL}', 'Novo', 'novo', 1000);
    insert into public.webhook_sources (id, organization_id, name, path_token, default_pipeline_id, default_stage_id)
      values ('${FONTE}', '${ORG}', 'Formulário', 'residuos-grants-token', '${FUNIL}', '${ETAPA}');
    insert into public.automation_rules (id, organization_id, name, trigger_event)
      values ('${REGRA}', '${ORG}', 'Regra', 'lead.created');
    insert into public.automation_rule_runs (id, organization_id, rule_id, status, actions_result)
      values ('${EXECUCAO}', '${ORG}', '${REGRA}', 'success', '[{"url":"https://exemplo.invalid/gancho"}]');

    insert into public.messages (id, organization_id, conversation_id, contact_id, channel_session_id, type, direction, status, body, sent_at, metadata)
      values ('${IMPORTADA}', '${ORG}', '${CONVERSA_DELE}', '${CONTATO_DELE}', '${CANAL}', 'text', 'outbound', 'sent', 'de meses atrás', now(), '{"historico_importado":"true"}');
  `);
});

describe("fonte de captação e execuções de automação são de gerente na REST", () => {
  it.each([LEITOR, ATENDENTE])("%s não lê a fonte nem o token dela", (quem) => {
    expect(
      contarComo(quem, `select count(*) from public.webhook_sources where id = '${FONTE}';`),
    ).toBe(0);
    expect(
      contarComo(
        quem,
        `select count(*) from public.webhook_sources where path_token = 'residuos-grants-token';`,
      ),
    ).toBe(0);
  });

  it("o gerente lê a fonte, com o token", () => {
    expect(
      como(GERENTE, `select path_token from public.webhook_sources where id = '${FONTE}';`),
    ).toBe("residuos-grants-token");
  });

  it.each([LEITOR, ATENDENTE])("%s não lê a execução da automação", (quem) => {
    expect(
      contarComo(
        quem,
        `select count(*) from public.automation_rule_runs where id = '${EXECUCAO}';`,
      ),
    ).toBe(0);
  });

  it("o gerente lê a execução", () => {
    expect(
      contarComo(
        GERENTE,
        `select count(*) from public.automation_rule_runs where id = '${EXECUCAO}';`,
      ),
    ).toBe(1);
  });

  it("reaplicar o arquivo não recria a leitura por empresa no meio do caminho", () => {
    const bloco = BASELINE.indexOf(
      "-- ---- resíduos da auditoria: papéis e policies (migration 9944) ----",
    );
    expect(bloco, "o bloco de policies da 9944 sumiu do baseline").toBeGreaterThan(0);
    for (const nome of [
      '"webhook_sources_select"',
      '"automation_rule_runs_select"',
      "tenant_isolation_lead_checkpoints_insert",
    ]) {
      const criacoes = BASELINE.split(`create policy ${nome} on`).length - 1;
      expect(criacoes, nome).toBe(1);
      expect(BASELINE.indexOf(`create policy ${nome} on`), nome).toBeGreaterThan(bloco);
    }
  });
});

describe("TRUNCATE fora de event_log e webhook_events_log", () => {
  it.each(["event_log", "webhook_events_log"])(
    "%s: nenhum papel do PostgREST tem TRUNCATE",
    (tabela) => {
      const linhas = sql(`
      select r.rolname || ':' || has_table_privilege(r.rolname, 'public.${tabela}', 'TRUNCATE')::text
        from pg_roles r where r.rolname in ('anon','authenticated','service_role') order by 1;`);
      expect(linhas.split("\n")).toEqual([
        "anon:false",
        "authenticated:false",
        "service_role:false",
      ]);
    },
  );

  it.each(["event_log", "webhook_events_log"])(
    "%s: a sessão recebe permission denied ao tentar",
    (tabela) => {
      expect(
        erro(() =>
          sql(`begin; set local role authenticated; truncate public.${tabela}; rollback;`),
        ),
      ).toMatch(/permission denied/i);
    },
  );

  it("o servidor segue lendo e gravando event_log", () => {
    const linhas = sql(`
      select has_table_privilege('service_role', 'public.event_log', 'SELECT')::text || ':' ||
             has_table_privilege('service_role', 'public.event_log', 'INSERT')::text || ':' ||
             has_table_privilege('service_role', 'public.webhook_events_log', 'INSERT')::text;`);
    expect(lastLine(linhas)).toBe("true:true:true");
  });

  it("o GRANT do dump não concede TRUNCATE a anon e authenticated nessas tabelas", () => {
    for (const tabela of ["event_log", "webhook_events_log"]) {
      const concessoes = BASELINE.match(
        new RegExp(
          `^GRANT [A-Z,]+ ON TABLE "public"\\."${tabela}" TO "(anon|authenticated)";$`,
          "gm",
        ),
      );
      expect(concessoes?.length, tabela).toBe(2);
      for (const c of concessoes ?? []) expect(c).not.toContain("TRUNCATE");
    }
  });
});

describe("resumo da IA: o atendente acrescenta só onde atende", () => {
  const resumo = (conversa: string | null, contato: string) =>
    `with w as (insert into public.lead_checkpoints (organization_id, contact_id, conversation_id, rolling_summary)
       values ('${ORG}', '${contato}', ${conversa ? `'${conversa}'` : "null"}, 'resumo') returning 1)
     select count(*) from w;`;

  it("na conversa do colega, que ele vê, recusa", () => {
    expect(
      contarComo(
        ATENDENTE,
        `select count(*) from public.conversations where id = '${CONVERSA_DO_COLEGA}';`,
      ),
    ).toBe(1);
    expect(erro(() => como(ATENDENTE, resumo(CONVERSA_DO_COLEGA, CONTATO_DO_COLEGA)))).toContain(
      "row-level security",
    );
    expect(erro(() => como(ATENDENTE, resumo(null, CONTATO_DO_COLEGA)))).toContain(
      "row-level security",
    );
  });

  it("na própria conversa e na sem dono, grava", () => {
    expect(como(ATENDENTE, resumo(CONVERSA_DELE, CONTATO_DELE))).toBe("1");
    expect(como(ATENDENTE, resumo(CONVERSA_SEM_DONO, CONTATO_SEM_DONO))).toBe("1");
    // A devolução ao agente solta a conversa e grava sem conversa: é este caminho.
    expect(como(ATENDENTE, resumo(null, CONTATO_SEM_DONO))).toBe("1");
  });

  it("o gerente grava na conversa de qualquer atendente", () => {
    expect(como(GERENTE, resumo(CONVERSA_DO_COLEGA, CONTATO_DO_COLEGA))).toBe("1");
  });

  it("quem só lê não grava", () => {
    expect(erro(() => como(LEITOR, resumo(CONVERSA_SEM_DONO, CONTATO_SEM_DONO)))).toContain(
      "row-level security",
    );
  });
});

describe("marca de histórico importado é do servidor", () => {
  const saida = (metadata: string) =>
    `with w as (insert into public.messages (organization_id, conversation_id, contact_id, channel_session_id, type, direction, status, body, sent_at, metadata)
       values ('${ORG}', '${CONVERSA_DELE}', '${CONTATO_DELE}', '${CANAL}', 'text', 'outbound', 'sent', 'oi', now(), '${metadata}') returning 1)
     select count(*) from w;`;

  it("a sessão não grava mensagem de saída marcada, nem na forma booleana", () => {
    expect(erro(() => como(ATENDENTE, saida('{"historico_importado":"true"}')))).toContain(
      "historico_importado_so_pelo_servidor",
    );
    expect(erro(() => como(ATENDENTE, saida('{"historico_importado":true}')))).toContain(
      "historico_importado_so_pelo_servidor",
    );
  });

  it("a mensagem de saída comum segue entrando pela sessão", () => {
    expect(como(ATENDENTE, saida("{}"))).toBe("1");
    expect(como(ATENDENTE, saida('{"historico_importado":"false"}'))).toBe("1");
  });

  it("a sessão não põe nem tira a marca de uma linha que existe", () => {
    expect(
      erro(() =>
        como(
          ATENDENTE,
          `update public.messages set metadata = '{}' where id = '${IMPORTADA}' returning 1;`,
        ),
      ),
    ).toContain("historico_importado_so_pelo_servidor");
  });

  it("o importador, com a chave de serviço, grava a marca", () => {
    expect(
      erro(() =>
        sql(`begin; set local role service_role;
          insert into public.messages (organization_id, conversation_id, contact_id, channel_session_id, type, direction, status, body, sent_at, metadata)
          values ('${ORG}', '${CONVERSA_DELE}', '${CONTATO_DELE}', '${CANAL}', 'text', 'outbound', 'sent', 'antiga', now(), '{"historico_importado":"true"}');
          rollback;`),
      ),
    ).toBe("");
  });
});

describe("as definer que gravam fazem a pergunta da policy restritiva", () => {
  const chamadas: Array<[string, string]> = [
    [
      "emit_event",
      `select public.emit_event('residuos.teste', 'conversation', '${CONVERSA_DELE}', '{}'::jsonb, '{}'::jsonb, '${ORG}');`,
    ],
    [
      "fn_conversation_assign",
      `select count(*) from public.fn_conversation_assign('${ORG}', '${CONVERSA_SEM_DONO}', '${COM_FATOR}', 'claim', null, false);`,
    ],
    ["fn_passagem_devolvida", `select public.fn_passagem_devolvida('${ORG}', '${CONVERSA_DELE}');`],
    [
      "fn_mesclar_contatos",
      `select public.fn_mesclar_contatos('${ORG}', '${CONTATO_DELE}', array['${CONTATO_SEM_DONO}']::uuid[]);`,
    ],
    [
      "fn_vocabulario_de_tags_operar",
      `select public.fn_vocabulario_de_tags_operar('${ORG}', 'renomear', 'velha', 'nova', null);`,
    ],
    [
      "fn_finalizar_comanda",
      `select public.fn_finalizar_comanda('${ORG}', '${CONTATO_DELE}', '${CONTATO_DELE}', 0);`,
    ],
    [
      "fn_estornar_comanda",
      `select public.fn_estornar_comanda('${ORG}', '${CONTATO_DELE}', 'motivo');`,
    ],
    [
      "fn_honorarios_parcela_pagar",
      `select public.fn_honorarios_parcela_pagar('${ORG}', '${CONTATO_DELE}', '${CONTATO_DELE}', null);`,
    ],
  ];

  it.each(chamadas)("%s: quem tem fator e está em aal1 recebe mfa_required", (_nome, chamada) => {
    expect(
      erro(() => como(COM_FATOR, chamada, { aal: "aal1", session_id: SESSAO_DO_TOKEN })),
    ).toContain("mfa_required");
  });

  it.each(chamadas)("%s: com o fator provado, a pergunta deixa passar", (_nome, chamada) => {
    expect(erro(() => como(COM_FATOR, chamada, { aal: "aal2" }))).not.toContain("mfa_required");
  });

  it.each(chamadas)("%s: quem não tem fator passa em aal1", (_nome, chamada) => {
    expect(erro(() => como(SEM_FATOR, chamada, { aal: "aal1" }))).not.toContain("mfa_required");
  });

  it.each(chamadas)("%s: a sessão do token de uso passa, como na policy", (_nome, chamada) => {
    const r = erro(() =>
      sql(`
        begin;
        insert into public.sessoes_de_token_de_uso (session_id, user_id, expires_at)
          values ('${SESSAO_DO_TOKEN}', '${COM_FATOR}', now() + interval '1 hour');
        set local role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${COM_FATOR}","aal":"aal1","session_id":"${SESSAO_DO_TOKEN}"}', true);
        ${chamada}
        rollback;`),
    );
    expect(r).not.toContain("mfa_required");
  });

  it("varredura: toda definer volátil que a sessão executa pergunta pelo fator, ou é declarada", () => {
    // Não gravam, ou só delegam a funções que perguntam.
    const declaradas = new Map<string, string>([
      ["encrypt_cpf", "só cifra o texto recebido; não lê nem grava tabela"],
      ["fn_log_event", "só delega a emit_event, que pergunta"],
      [
        "fn_appointment_change",
        "só delega a fn_calendar_service_create_authenticated e fn_appointment_change_core, que perguntam",
      ],
    ]);
    const sem = sql(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef and p.provolatile = 'v'
         and p.prorettype <> 'trigger'::regtype
         and has_function_privilege('authenticated', p.oid, 'EXECUTE')
         and p.prosrc !~ '(fn_sessao_alcanca_dados|fn_session_mfa_proven)'
       order by 1;`)
      .split("\n")
      .filter(Boolean);
    expect(sem.filter((n) => !declaradas.has(n))).toEqual([]);
    expect(
      [...declaradas.keys()].filter((n) => !sem.includes(n)),
      "declarada que já pergunta: remova",
    ).toEqual([]);
  });
});

describe("reaplicar o baseline não troca a versão final por uma antiga", () => {
  /** Toda definição de `public.<nome>` no arquivo, na ordem. */
  function definicoes(nome: string): string[] {
    const re = new RegExp(
      `create\\s+or\\s+replace\\s+function\\s+"?public"?\\."?${nome}"?\\s*\\(`,
      "gi",
    );
    const achadas: string[] = [];
    for (let m = re.exec(BASELINE); m !== null; m = re.exec(BASELINE)) {
      const abre = /\$([a-z_]*)\$/i.exec(BASELINE.slice(m.index, m.index + 4000));
      if (!abre) throw new Error(`sem delimitador em ${nome}`);
      const fim = BASELINE.indexOf(abre[0], m.index + abre.index + abre[0].length) + abre[0].length;
      const pontoEVirgula = BASELINE.indexOf(";", fim);
      achadas.push(BASELINE.slice(m.index, pontoEVirgula + 1));
    }
    return achadas;
  }

  const CLASSE = [
    "decrypt_cpf",
    "fn_is_platform_admin",
    "fn_agencia_criar_empresa",
    "fn_agencia_entrar",
    "fn_empresa_remover_agencia",
    "fn_via_agencia_so_pelo_servidor",
    "fn_calendar_service_book",
    "fn_crm_proposals_transicao_da_sessao",
    "fn_finalizar_comanda",
    "fn_estornar_comanda",
    "fn_honorarios_parcela_pagar",
    "fn_passagem_devolvida",
  ];

  it.each(CLASSE)(
    "%s: cada definição do arquivo, aplicada no banco, deixa a função como a final",
    (nome) => {
      const lista = definicoes(nome);
      expect(lista.length, nome).toBeGreaterThan(1);
      const def = `(select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proname = '${nome}')`;
      const final = ultimaLinhaDeDado(sql(`select md5(${def});`));
      for (const [i, texto] of lista.entries()) {
        const depois = ultimaLinhaDeDado(sql(`begin;\n${texto}\nselect md5(${def});\nrollback;`));
        expect(depois, `${nome}, definição ${i + 1} de ${lista.length}`).toBe(final);
      }
    },
  );
});
