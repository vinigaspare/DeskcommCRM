import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql, writeCountAs } from "./gov-helpers";

/**
 * RESÍDUOS DA AUDITORIA DE 04/11 (migration 9945).
 *
 * 1. Anonimizar um participante de grupo tira também o que sobra dele FORA das
 *    mensagens que ele escreveu: a menção nas mensagens dos outros e o que a IA
 *    derivou da conversa do grupo (resumo, rastro do turno, ferramentas do run,
 *    eventos da conversa). A conversa do grupo pertence ao contato do grupo, e
 *    nenhuma cascata "do contato" a alcançava.
 * 2. Quem está na empresa pela agência não reativa vínculo revogado nenhum: nem
 *    pela Equipe, nem apagando a linha, nem pelo convite (decisão do dono).
 * 3. A agência pode pôr conta nova, e isso fica registrado: auditoria e aviso na
 *    Central para cada admin da empresa que não veio da agência.
 */
const ORG = "f4000000-0000-4000-8000-000000000001";
const SESSAO = "f4000000-2222-4000-8000-000000000001";
const AGENTE = "f4000000-5555-4000-8000-000000000001";
const VERSAO = "f4000000-5555-4000-8000-000000000002";
const PARTICIPANTE = "f4000000-3333-4000-8000-000000000001";
const OUTRA = "f4000000-3333-4000-8000-000000000002";
const GRUPO = "f4000000-3333-4000-8000-000000000003";
const GRUPO_SEM_ELE = "f4000000-3333-4000-8000-000000000004";
const GRUPO_ANTIGO = "f4000000-3333-4000-8000-000000000005";
const CONV_GRUPO = "f4000000-4444-4000-8000-000000000001";
const CONV_SEM_ELE = "f4000000-4444-4000-8000-000000000002";
const CONV_ANTIGA = "f4000000-4444-4000-8000-000000000003";
const MSG_DELE = "f4000000-6666-4000-8000-000000000001";
const MSG_QUE_O_MENCIONA = "f4000000-6666-4000-8000-000000000002";
const MSG_QUE_MENCIONA_OUTRA = "f4000000-6666-4000-8000-000000000003";
const MSG_NO_GRUPO_SEM_ELE = "f4000000-6666-4000-8000-000000000004";
const MSG_JA_REDIGIDA = "f4000000-6666-4000-8000-000000000005";
const LID_DELE = "555666777888";
const LID_PARECIDO = "5556667778889";
const LID_DA_OUTRA = "999888777666";

const AGENCIA = "f4000000-0000-4000-8000-000000000002";
const EMPRESA = "f4000000-0000-4000-8000-000000000003";
const EMPRESA_SEM_DONO = "f4000000-0000-4000-8000-000000000004";
const DONO = "f4000000-1111-4000-8000-000000000001";
const DA_AGENCIA = "f4000000-1111-4000-8000-000000000002";
const OUTRO_ADMIN = "f4000000-1111-4000-8000-000000000003";

const BASELINE = readFileSync(join(process.cwd(), "supabase", "baseline.sql"), "utf8");
const INICIO = "-- ---- resíduos: grupo anonimizado e limites da agência (migration 9945) ----";
const FIM = "-- ---- fim: resíduos: grupo anonimizado e limites da agência (migration 9945) ----";

function blocoDoBaseline(): string {
  const i = BASELINE.lastIndexOf(INICIO);
  const f = BASELINE.indexOf(FIM, i);
  if (i < 0 || f < 0) throw new Error("bloco da 9945 não encontrado no baseline");
  return BASELINE.slice(i, f + FIM.length);
}

function um(consulta: string): string {
  return lastLine(sql(consulta));
}

function recusaDe(acao: () => unknown): string {
  try {
    return `passou: ${String(acao())}`;
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

function mensagemDeGrupo(id: string, conversa: string, grupo: string, body: string, metadata: object): void {
  sql(`insert into public.messages(id, organization_id, conversation_id, channel_session_id, contact_id, type,
         direction, status, sent_via, body, sent_at, metadata)
       values ('${id}', '${ORG}', '${conversa}', '${SESSAO}', '${grupo}', 'text', 'inbound', 'delivered',
               'external_device', $txt$${body}$txt$, '2026-11-01T12:00:00Z', $json$${JSON.stringify(metadata)}$json$::jsonb);`);
}

function derivadosDaConversa(conversa: string, grupo: string, inbound: string | null, rotulo: string): void {
  sql(`
    insert into public.lead_checkpoints (organization_id, contact_id, conversation_id, rolling_summary, commitments, next_action)
      values ('${ORG}', '${grupo}', '${conversa}', 'Paulo disse que o CPF dele é 123 (${rotulo})',
              '["mandar boleto ao Paulo"]'::jsonb, 'ligar para o Paulo');
    insert into public.agent_turn_traces (organization_id, preview_run_id, is_dry_run, status, error_message,
                                          conversation_id, ferramentas, tokens_in)
      values ('${ORG}', 'f4-${rotulo}', true, 'failed', 'o Paulo escreveu: meu CPF é 123', '${conversa}',
              '[{"nome":"buscar_pedido","estado":"falhou","erro":"pedido do Paulo não achado"}]'::jsonb, 7);
    insert into public.event_log (organization_id, event_type, entity_kind, entity_id, payload)
      values ('${ORG}', 'conversation.updated', 'conversation', '${conversa}',
              jsonb_build_object('body_preview', 'Paulo: meu CPF é 123', 'metadata', jsonb_build_object('x', 1),
                                 'conversation_id', '${conversa}'));
    ${
      inbound
        ? `insert into public.ai_agent_runs (organization_id, agent_id, agent_version_id, contact_id, status,
                                            inbound_message_id, tool_calls)
             values ('${ORG}', '${AGENTE}', '${VERSAO}', '${grupo}', 'completed', '${inbound}',
                     '[{"step":1,"text":"o Paulo pediu boleto","tool_calls":[{"tool_name":"crm_get_lead","args":{"name":"Paulo"}}]}]'::jsonb);`
        : ""
    }
  `);
}

function derivados(conversa: string): string {
  return um(`
    select (select rolling_summary || '/' || commitments::text || '/' || coalesce(next_action, '<null>')
              from public.lead_checkpoints where conversation_id = '${conversa}')
        || ' | ' || (select coalesce(error_message, '<null>') || '/' ||
                            coalesce(ferramentas->0->>'erro', '<null>') || '/' || (ferramentas->0->>'nome') || '/' || tokens_in
                       from public.agent_turn_traces where conversation_id = '${conversa}')
        || ' | ' || (select (payload ? 'body_preview')::text || '/' || (payload ? 'metadata')::text || '/' ||
                            (payload->>'conversation_id' = '${conversa}')::text
                       from public.event_log where entity_kind = 'conversation' and entity_id = '${conversa}');`);
}

function runDaMensagem(mensagem: string): string {
  return um(`select tool_calls::text from public.ai_agent_runs where inbound_message_id = '${mensagem}';`);
}

function msg(id: string): string {
  return um(`select body || ' | ' || metadata::text from public.messages where id = '${id}';`);
}

beforeAll(() => {
  sql(`
    insert into public.organizations(id, slug, legal_name, display_name) values ('${ORG}', 'f4-org', 'F4', 'F4');
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${SESSAO}', '${ORG}', 'f4-${SESSAO}', '\\x00'::bytea);
    insert into public.ai_agents (id, organization_id, name, model, system_prompt)
      values ('${AGENTE}', '${ORG}', 'Agente F4', 'anthropic/claude-sonnet-4-6', 'teste');
    insert into public.ai_agent_versions (id, organization_id, agent_id, version_number, system_prompt, provider, model,
                                          channel_session_id, status)
      values ('${VERSAO}', '${ORG}', '${AGENTE}', 1, 'teste', 'anthropic', 'anthropic/claude-sonnet-4-6', '${SESSAO}', 'published');
    insert into public.contacts (id, organization_id, name, display_name, phone_number, source_metadata) values
      ('${PARTICIPANTE}', '${ORG}', 'Paulo', 'Paulo', '+5511987654321', '{"waha_lid":"${LID_DELE}@lid"}'),
      ('${OUTRA}', '${ORG}', 'Rita', 'Rita', '+5511911112222', '{"waha_lid":"${LID_DA_OUTRA}@lid"}');
    insert into public.contacts (id, organization_id, name, display_name, kind, source, source_metadata) values
      ('${GRUPO}', '${ORG}', 'Grupo', 'Grupo', 'whatsapp_group', 'whatsapp_group', '{"group_chat_id":"f4-1@g.us"}'),
      ('${GRUPO_SEM_ELE}', '${ORG}', 'Grupo 2', 'Grupo 2', 'whatsapp_group', 'whatsapp_group', '{"group_chat_id":"f4-2@g.us"}'),
      ('${GRUPO_ANTIGO}', '${ORG}', 'Grupo 3', 'Grupo 3', 'whatsapp_group', 'whatsapp_group', '{"group_chat_id":"f4-3@g.us"}');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, is_group) values
      ('${CONV_GRUPO}', '${ORG}', '${GRUPO}', '${SESSAO}', 'open', true),
      ('${CONV_SEM_ELE}', '${ORG}', '${GRUPO_SEM_ELE}', '${SESSAO}', 'open', true),
      ('${CONV_ANTIGA}', '${ORG}', '${GRUPO_ANTIGO}', '${SESSAO}', 'open', true);
  `);
  mensagemDeGrupo(MSG_DELE, CONV_GRUPO, GRUPO, "meu CPF é 123", {
    raw_type: "chat",
    group_sender: { name: "Paulo", phone: "+551187654321", lid: null },
  });
  mensagemDeGrupo(MSG_QUE_O_MENCIONA, CONV_GRUPO, GRUPO, `@${LID_DELE} e @${LID_PARECIDO}, olhem isto`, {
    raw_type: "chat",
    group_sender: { name: "Rita", phone: "+5511911112222", lid: LID_DA_OUTRA },
    mentions: [
      { name: "Paulo", phone: "+5511987654321", lid: LID_DELE },
      { name: null, phone: null, lid: LID_PARECIDO },
    ],
  });
  mensagemDeGrupo(MSG_QUE_MENCIONA_OUTRA, CONV_GRUPO, GRUPO, `@${LID_DA_OUTRA} bom dia`, {
    raw_type: "chat",
    group_sender: { name: "Paulo", phone: null, lid: LID_DELE },
    mentions: [{ name: "Rita", phone: "+5511911112222", lid: LID_DA_OUTRA }],
  });
  mensagemDeGrupo(MSG_NO_GRUPO_SEM_ELE, CONV_SEM_ELE, GRUPO_SEM_ELE, "só a Rita fala aqui", {
    raw_type: "chat",
    group_sender: { name: "Rita", phone: "+5511911112222", lid: LID_DA_OUTRA },
  });
  derivadosDaConversa(CONV_GRUPO, GRUPO, MSG_DELE, "grupo");
  derivadosDaConversa(CONV_SEM_ELE, GRUPO_SEM_ELE, MSG_NO_GRUPO_SEM_ELE, "sem-ele");

  // A conversa de grupo de um participante anonimizado ANTES deste bloco: a mensagem
  // dele já está redigida e o derivado ficou. É o que a cura alcança.
  mensagemDeGrupo(MSG_JA_REDIGIDA, CONV_ANTIGA, GRUPO_ANTIGO, "meu CPF é 123", {
    raw_type: "chat",
    group_sender: { name: "Paulo", phone: "+5521900001111", lid: null },
  });
  derivadosDaConversa(CONV_ANTIGA, GRUPO_ANTIGO, MSG_JA_REDIGIDA, "antiga");
  sql(`select pg_sleep(0.01);
       update public.messages set body = '[mensagem anonimizada]', metadata = '{}'::jsonb, updated_at = now()
        where id = '${MSG_JA_REDIGIDA}';`);

  // Agência.
  sql(`
    insert into auth.users(id, email, raw_user_meta_data) values
      ('${DONO}', 'dono@f4.invariant.test', '{}'),
      ('${DA_AGENCIA}', 'agencia@f4.invariant.test', '{}'),
      ('${OUTRO_ADMIN}', 'outro@f4.invariant.test', '{}');
    insert into public.organizations(id, slug, legal_name, display_name, e_agencia) values
      ('${AGENCIA}', 'f4-agencia', 'Agência F4', 'Agência F4', true),
      ('${EMPRESA}', 'f4-empresa', 'Empresa F4', 'Empresa F4', false),
      ('${EMPRESA_SEM_DONO}', 'f4-sem-dono', 'Sem dono F4', 'Sem dono F4', false);
    insert into public.agencia_empresas(agencia_id, organization_id) values
      ('${AGENCIA}', '${EMPRESA}'), ('${AGENCIA}', '${EMPRESA_SEM_DONO}');
    insert into public.user_organizations(user_id, organization_id, role, accepted_at, via_agencia) values
      ('${DA_AGENCIA}', '${AGENCIA}', 'admin', now(), false),
      ('${DONO}', '${EMPRESA}', 'admin', now(), false),
      ('${OUTRO_ADMIN}', '${EMPRESA}', 'admin', now(), false),
      ('${DA_AGENCIA}', '${EMPRESA}', 'admin', now(), true),
      ('${DA_AGENCIA}', '${EMPRESA_SEM_DONO}', 'admin', now(), true);
  `);
}, 60_000);

const DERIVADO_INTACTO =
  'Paulo disse que o CPF dele é 123 (grupo)/["mandar boleto ao Paulo"]/ligar para o Paulo | ' +
  "o Paulo escreveu: meu CPF é 123/pedido do Paulo não achado/buscar_pedido/7 | true/true/true";
const DERIVADO_REDIGIDO =
  "[resumo anonimizado]/[]/<null> | <null>/<null>/buscar_pedido/7 | false/false/true";

describe("1. participante de grupo anonimizado", () => {
  it("antes: os derivados da conversa do grupo trazem o que ele disse (controle)", () => {
    expect(derivados(CONV_GRUPO)).toBe(DERIVADO_INTACTO);
    expect(runDaMensagem(MSG_DELE)).toContain("o Paulo pediu boleto");
  });

  it("anonimizar tira a menção a ele, o derivado da conversa do grupo e o run que o respondeu", () => {
    sql(`update public.contacts set name = null, display_name = 'Contato Anonimizado #f4', phone_number = null,
           source_metadata = '{}'::jsonb, is_anonymized = true, anonymized_at = now(), updated_at = now()
         where id = '${PARTICIPANTE}';`);

    // A menção: sai a entrada dele, o @lid dele vira @anonimizado; o lid parecido fica.
    const mencao = msg(MSG_QUE_O_MENCIONA);
    expect(mencao).toContain(`@anonimizado e @${LID_PARECIDO}, olhem isto`);
    expect(mencao).not.toContain("Paulo");
    expect(mencao).not.toContain("5511987654321");
    expect(mencao).toContain(`"lid": "${LID_PARECIDO}"`);
    expect(mencao).toContain('"name": "Rita"');

    expect(derivados(CONV_GRUPO)).toBe(DERIVADO_REDIGIDO);
    const run = runDaMensagem(MSG_DELE);
    expect(run).not.toContain("Paulo");
    expect(run).toContain("crm_get_lead");

    // A mensagem dele continua redigida pelo gatilho de sempre (as duas grafias).
    expect(msg(MSG_DELE)).toBe("[mensagem anonimizada] | {}");
    expect(msg(MSG_QUE_MENCIONA_OUTRA)).toBe("[mensagem anonimizada] | {}");
  });

  it("o grupo em que ele não falou fica como estava", () => {
    expect(derivados(CONV_SEM_ELE)).toBe(DERIVADO_INTACTO.replace("(grupo)", "(sem-ele)"));
    expect(runDaMensagem(MSG_NO_GRUPO_SEM_ELE)).toContain("o Paulo pediu boleto");
    expect(msg(MSG_NO_GRUPO_SEM_ELE)).toContain("só a Rita fala aqui");
  });

  it("a cura alcança a conversa de grupo que já tinha mensagem redigida", () => {
    expect(derivados(CONV_ANTIGA)).toBe(DERIVADO_INTACTO.replace("(grupo)", "(antiga)"));
    sql(blocoDoBaseline());
    const curado = derivados(CONV_ANTIGA);
    expect(curado.split(" | ").slice(0, 2).join(" | ")).toBe(
      DERIVADO_REDIGIDO.split(" | ").slice(0, 2).join(" | "),
    );
    expect(runDaMensagem(MSG_JA_REDIGIDA)).not.toContain("Paulo");
    // O resumo que a IA escreve DEPOIS da redação não é apagado pela reaplicação
    // seguinte do baseline (cada update.sh reaplica o bloco).
    sql(`select pg_sleep(0.01);
         insert into public.lead_checkpoints (organization_id, contact_id, conversation_id, rolling_summary)
           values ('${ORG}', '${GRUPO_ANTIGO}', '${CONV_ANTIGA}', 'resumo novo, sem ninguém anonimizado');`);
    sql(blocoDoBaseline());
    expect(
      um(`select count(*) from public.lead_checkpoints
           where conversation_id = '${CONV_ANTIGA}' and rolling_summary = 'resumo novo, sem ninguém anonimizado';`),
    ).toBe("1");
    // E reaplicar não toca o grupo sem mensagem redigida.
    expect(derivados(CONV_SEM_ELE)).toBe(DERIVADO_INTACTO.replace("(grupo)", "(sem-ele)"));
  });
});

function novaPessoa(nome = ""): string {
  const id = randomUUID();
  sql(`insert into auth.users(id, email, raw_user_meta_data)
         values ('${id}', '${id}@f4.invariant.test', jsonb_build_object('full_name', '${nome}'));`);
  return id;
}

function membroRevogado(empresa = EMPRESA): string {
  const id = novaPessoa();
  sql(`insert into public.user_organizations(user_id, organization_id, role, accepted_at, revoked_at)
         values ('${id}', '${empresa}', 'agent', now() - interval '2 days', now() - interval '1 day');`);
  return id;
}

function revogado(userId: string, empresa = EMPRESA): string {
  return um(`select (revoked_at is not null)::text from public.user_organizations
              where user_id = '${userId}' and organization_id = '${empresa}';`);
}

function aceitar(userId: string, convidou: string, empresa = EMPRESA, papel = "agent"): string {
  return um(`set role service_role;
             select public.fn_accept_team_invite('${userId}', '${empresa}', '${papel}', '${convidou}', now(), now())::text;`);
}

const reativar = (userId: string, empresa = EMPRESA) =>
  `update public.user_organizations set revoked_at = null, updated_at = now() where user_id = '${userId}' and organization_id = '${empresa}'`;

describe("2. quem foi revogado só volta pelo dono", () => {
  it("quem está pela agência não reativa membro comum revogado; o dono reativa", () => {
    const m = membroRevogado();
    expect(recusaDe(() => writeCountAs(DA_AGENCIA, reativar(m)))).toContain("agencia_nao_reativa_vinculo_revogado");
    expect(revogado(m)).toBe("true");
    expect(writeCountAs(DONO, reativar(m))).toBe(1);
    expect(revogado(m)).toBe("false");
  });

  it("nem apagando a linha revogada para pôr de novo", () => {
    const m = membroRevogado();
    const apagar = `delete from public.user_organizations where user_id = '${m}' and organization_id = '${EMPRESA}'`;
    expect(recusaDe(() => writeCountAs(DA_AGENCIA, apagar))).toContain("agencia_nao_reativa_vinculo_revogado");
    expect(revogado(m)).toBe("true");
  });

  it("o convite emitido pela agência não traz de volta quem foi revogado; o do dono traz", () => {
    const m = membroRevogado();
    expect(recusaDe(() => aceitar(m, DA_AGENCIA))).toContain("agencia_nao_reativa_vinculo_revogado");
    expect(revogado(m)).toBe("true");
    expect(aceitar(m, DONO)).toContain('"changed": true');
    expect(revogado(m)).toBe("false");
  });
});

function auditoria(userId: string): string {
  return um(`select count(*) || '|' || coalesce(string_agg(distinct actor_user_id::text, ','), '-') || '|' ||
                    coalesce(string_agg(distinct metadata->>'por', ','), '-')
               from public.api_audit_log
              where action = 'agencia.conta_adicionada' and metadata->>'target_user_id' = '${userId}';`);
}

function avisos(nome: string, empresa = EMPRESA): string {
  return um(`select count(*) || '|' || coalesce(string_agg(coalesce(para_user_id::text, 'empresa'), ',' order by para_user_id), '-')
               from public.agent_inbox_items
              where organization_id = '${empresa}' and kind = 'conta_adicionada_pela_agencia'
                and body like '${nome} entrou na equipe como %';`);
}

describe("3. conta nova pela agência fica registrada", () => {
  it("o aceite do convite da agência audita e avisa cada admin da empresa, sem o e-mail", () => {
    const nova = novaPessoa("Nina Nova");
    expect(aceitar(nova, DA_AGENCIA)).toContain('"changed": true');
    expect(auditoria(nova)).toBe(`1|${DA_AGENCIA}|convite`);
    expect(avisos("Nina Nova")).toBe(`2|${[DONO, OUTRO_ADMIN].sort().join(",")}`);
    expect(
      um(`select count(*) from public.agent_inbox_items where kind = 'conta_adicionada_pela_agencia'
            and (body like '%@%' or para_user_id = '${DA_AGENCIA}' or para_user_id = '${nova}');`),
    ).toBe("0");
  });

  // Até a 9958 a agência podia pôr a linha direto pela sessão, e este caso
  // conferia que ela ficava registrada. Hoje incluir membro direto pela sessão
  // é só do admin da instalação: a linha nem nasce, e não há o que registrar.
  it("a agência não põe a linha direto pela sessão", () => {
    const nova = novaPessoa("Otto Direto");
    expect(
      recusaDe(() =>
        writeCountAs(
          DA_AGENCIA,
          `insert into public.user_organizations(user_id, organization_id, role, accepted_at)
             values ('${nova}', '${EMPRESA}', 'viewer', now())`,
        ),
      ),
    ).toContain("row-level security");
    expect(auditoria(nova)).toBe("0|-|-");
    expect(avisos("Otto Direto")).toBe("0|-");
  });

  it("conta posta pelo dono não gera aviso de agência (controle)", () => {
    const nova = novaPessoa("Dora Dono");
    expect(aceitar(nova, DONO)).toContain('"changed": true');
    expect(auditoria(nova)).toBe("0|-|-");
    expect(avisos("Dora Dono")).toBe("0|-");
  });

  it("sem dono na empresa: o aviso fica para a empresa; e o dono chegando não é avisado de si", () => {
    const atendente = novaPessoa("Ana Atende");
    aceitar(atendente, DA_AGENCIA, EMPRESA_SEM_DONO, "agent");
    expect(avisos("Ana Atende", EMPRESA_SEM_DONO)).toBe("1|empresa");

    const dono = novaPessoa("Davi Dono");
    aceitar(dono, DA_AGENCIA, EMPRESA_SEM_DONO, "admin");
    expect(auditoria(dono)).toBe(`1|${DA_AGENCIA}|convite`);
    expect(avisos("Davi Dono", EMPRESA_SEM_DONO)).toBe("0|-");
  });
});
