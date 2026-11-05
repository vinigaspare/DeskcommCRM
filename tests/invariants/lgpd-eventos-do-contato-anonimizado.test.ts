import { readFileSync } from "node:fs";

import { beforeAll, describe, expect, it } from "vitest";

import { chaveDeDisparoTemporal, GATILHO_SILENCIO, naoDisparadosTemporais } from "@/lib/automation/gatilhos-de-tempo";

import { sql } from "./gov-helpers";

/**
 * A ANONIMIZAÇÃO ALCANÇA O `event_log` (migration 9932).
 *
 * A tabela não tem poda de propósito: é o livro-razão de idempotência dos gatilhos de
 * tempo. Então o texto, o telefone e o usuário ficavam legíveis nela sem prazo. A prova
 * aqui é o efeito no banco, pela cascata real e pelos emissores reais onde há gatilho:
 * nenhum dado da pessoa sobra, a fila e as travas não mudam, e o vizinho e a outra
 * empresa não são tocados nem no `updated_at`.
 */

const id = (n: number) => `99320000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = id(1);
const OUTRA_ORG = id(2);
const DATA_DO_CAMPO = "1990-05-17";

interface Pessoa {
  org: string;
  n: number;
  contato: string;
  secundario: string;
  conversa: string;
  sessao: string;
  regra: string;
  pipeline: string;
  etapa: string;
  negocio: string;
  negocioPorVinculo: string;
  mensagem: string;
  mensagemNoGrupo: string;
  /** Cada dado de pessoa semeado casa com isto. */
  telefone: string;
  marca: string;
}

function pessoa(base: number, org: string): Pessoa {
  return {
    org,
    n: base,
    contato: id(base),
    secundario: id(base + 1),
    conversa: id(base + 2),
    sessao: id(base + 3),
    regra: id(base + 4),
    pipeline: id(base + 5),
    etapa: id(base + 6),
    negocio: id(base + 7),
    negocioPorVinculo: id(base + 8),
    mensagem: id(base + 9),
    mensagemNoGrupo: id(base + 10),
    telefone: `5511900000${base}`,
    marca: `pessoa-${base}`,
  };
}

const ALVO = pessoa(100, ORG);
const VIZINHO = pessoa(200, ORG);
const DE_FORA = pessoa(300, OUTRA_ORG);
const JA_ANONIMO = pessoa(400, ORG);

const GRUPO = { contato: id(900), conversa: id(901), sessao: id(902) };
const GRUPO_DE_FORA = { contato: id(910), conversa: id(911), sessao: id(912) };
const grupoDe = (p: Pessoa) => (p.org === ORG ? GRUPO : GRUPO_DE_FORA);

const evento = (p: Pessoa, n: number) => id(p.n + 20 + n);

const EV_COMENTARIO = 0;
const EV_DM = 1;
const EV_BOTAO = 2;
const EV_TELEFONE = 3;
const EV_ETIQUETA = 4;
const EV_ANIVERSARIO = 5;
const EV_ANONIMIZADO_ANTIGO = 6;
const EV_TELEFONE_DO_SECUNDARIO = 7;
const EV_NEGOCIO_CRIADO = 8;
const EV_NEGOCIO_ETIQUETA = 9;
const EV_DATA_DO_FUNIL = 10;
const EV_SILENCIO = 11;
const EV_NEGOCIO_POR_VINCULO = 12;
const EV_MENCAO = 13;
const EV_PASSAGEM = 14;
const EV_FALHA = 15;
const EV_PINO = 16;
const EV_DESPACHO = 17;

const ANCORA = "2026-11-01T10:00:00.000Z";

function criarGrupo(g: typeof GRUPO, org: string): void {
  sql(`
    insert into public.contacts (id, organization_id, name, display_name, kind, source_metadata)
      values ('${g.contato}', '${org}', 'Grupo', 'Grupo', 'whatsapp_group', '{"whatsapp_group": {"chat_id": "${g.contato}@g.us"}}'::jsonb);
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${g.sessao}', '${org}', 'lgpd-9932-${g.sessao}', '\\x00'::bytea);
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, is_group)
      values ('${g.conversa}', '${org}', '${g.contato}', '${g.sessao}', 'open', true);
  `);
}

function criarPessoa(p: Pessoa): void {
  sql(`
    insert into public.contacts (id, organization_id, name, display_name, phone_number)
      values ('${p.contato}', '${p.org}', 'Fictícia ${p.marca}', 'Fictícia ${p.marca}', '+${p.telefone}');
    insert into public.contacts (id, organization_id, name, display_name, is_merged_into, merged_at)
      values ('${p.secundario}', '${p.org}', 'Secundária', 'Secundária', '${p.contato}', now());
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${p.sessao}', '${p.org}', 'lgpd-9932-${p.sessao}', '\\x00'::bytea);
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${p.conversa}', '${p.org}', '${p.contato}', '${p.sessao}', 'open');
    insert into public.automation_rules (id, organization_id, name, trigger_event)
      values ('${p.regra}', '${p.org}', 'Regra ${p.regra}', '${GATILHO_SILENCIO}');
    insert into public.crm_pipelines (id, organization_id, name, slug)
      values ('${p.pipeline}', '${p.org}', 'Funil', 'funil-${p.pipeline.slice(-4)}');
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
      values ('${p.etapa}', '${p.org}', '${p.pipeline}', 'Novo', 'novo', 1000);
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, contact_id)
      values ('${p.negocio}', '${p.org}', '${p.pipeline}', '${p.etapa}', 'Negócio', '${p.contato}'),
             ('${p.negocioPorVinculo}', '${p.org}', '${p.pipeline}', '${p.etapa}', 'Vínculo', null);
    insert into public.crm_lead_links (organization_id, lead_id, target_kind, target_id, link_kind)
      values ('${p.org}', '${p.negocioPorVinculo}', 'contact', '${p.contato}', 'cliente');
  `);
}

/** Mensagens pelos emissores reais: o INSERT aciona `fn_emit_message_event`. */
function semearMensagens(p: Pessoa, corpo: string, remetenteNoMetadata: boolean): void {
  const g = grupoDe(p);
  const metadata = remetenteNoMetadata
    ? `{"group_sender": {"name": "Fictícia", "phone": "${p.telefone}", "lid": null}}`
    : "{}";
  sql(`
    insert into public.messages (id, organization_id, conversation_id, contact_id, channel_session_id, direction, type, body, external_id, status)
      values ('${p.mensagem}', '${p.org}', '${p.conversa}', '${p.contato}', '${p.sessao}', 'inbound', 'text', '${corpo}', '${p.telefone}@c.us_${p.n}', 'received');
    insert into public.messages (id, organization_id, conversation_id, contact_id, channel_session_id, direction, type, body, external_id, status, metadata)
      values ('${p.mensagemNoGrupo}', '${p.org}', '${g.conversa}', '${g.contato}', '${g.sessao}', 'inbound', 'text', '${corpo}', '${p.telefone}@g.us_${p.n}', 'received', '${metadata}'::jsonb);
    update public.event_log set last_error = 'recusado: ${p.telefone}'
     where organization_id = '${p.org}' and entity_kind = 'message' and entity_id = '${p.mensagem}';
  `);
}

/** O mesmo formato de cada emissor (ver `lib/channels/instagram/entrada.ts` e os demais). */
function semearEventos(p: Pessoa): void {
  const linha = (
    n: number,
    tipo: string,
    kind: string,
    entidade: string,
    payload: Record<string, unknown>,
    fila = "'done', 0, '{}'::text[], null::timestamptz, null::text",
  ) =>
    `('${evento(p, n)}', '${p.org}', '${tipo}', '${kind}', '${entidade}', '${JSON.stringify(payload)}'::jsonb, ${fila})`;
  const instagram = {
    contact_id: p.contato,
    channel_session_id: p.sessao,
    igsid: `${p.marca}-igsid`,
    text: `${p.marca} perguntou o preço`,
  };
  sql(`
    insert into public.event_log (id, organization_id, event_type, entity_kind, entity_id, payload, status, attempts, consumed_by, next_attempt_at, last_error)
    values
      ${[
        // Pendente, já tentado, com próxima tentativa marcada.
        linha(EV_COMENTARIO, "instagram.comment_received", "contact", p.contato,
          { ...instagram, comment_id: `${p.marca}-comentario`, media_id: "post-da-empresa", usuario: p.marca },
          `'pending', 2, '{automation-rules}'::text[], '2030-01-01T00:00:00Z'::timestamptz, 'recusado: ${p.telefone}'`),
        linha(EV_DM, "instagram.dm_received", "contact", p.contato, { ...instagram, message_id: p.mensagem, origem: "dm" }),
        // Em andamento: um consumidor está com a linha na mão.
        linha(EV_BOTAO, "instagram.button_clicked", "contact", p.contato,
          { ...instagram, regra_id: p.regra, botao_id: "b1", titulo: `${p.marca} quero` },
          `'processing', 1, '{automation-rules}'::text[], null, null`),
        linha(EV_TELEFONE, "contact.phone_added", "contact", p.contato, { phone_number: `+${p.telefone}` }),
        linha(EV_ETIQUETA, "contact.tag_added", "contact", p.contato,
          { added_tags: [`${p.marca}-etiqueta`], tags: [`${p.marca}-etiqueta`], service_origin: { kind: "command" } }),
        linha(EV_ANIVERSARIO, "contact.birthday", "contact", p.contato, { local_date: DATA_DO_CAMPO }),
        linha(EV_ANONIMIZADO_ANTIGO, "contact.anonymized", "contact", p.contato,
          { contact_id: p.contato, justification: `pedido de ${p.marca}` }),
        linha(EV_TELEFONE_DO_SECUNDARIO, "contact.phone_added", "contact", p.secundario, { phone_number: `+${p.telefone}` }),
        linha(EV_NEGOCIO_CRIADO, "lead.created", "crm_lead", p.negocio,
          { title: `${p.marca} ${p.telefone}`, pipeline_id: p.pipeline, service_origin: { kind: "command" } }),
        linha(EV_NEGOCIO_ETIQUETA, "lead.tag_added", "crm_lead", p.negocio, { added_tags: [`${p.marca}-etiqueta`], tags: [] }),
        linha(EV_DATA_DO_FUNIL, "lead.date_field_due", "crm_lead", p.negocio,
          { rule_id: p.regra, pipeline_id: p.pipeline, campo: "casamento", dias: 3, local_date: "2026-11-02", date: DATA_DO_CAMPO, valor: DATA_DO_CAMPO }),
        linha(EV_SILENCIO, GATILHO_SILENCIO, "crm_lead", p.negocio,
          { rule_id: p.regra, dias: 3, ancora: ANCORA, direcao: "inbound", silencio_desde: ANCORA }),
        linha(EV_NEGOCIO_POR_VINCULO, "lead.created", "crm_lead", p.negocioPorVinculo, { title: `${p.marca} vínculo` }),
        linha(EV_MENCAO, "user.mentioned", "conversation_note", p.conversa,
          { conversation_id: p.conversa, body_preview: `${p.marca} na nota` }),
        linha(EV_PASSAGEM, "ai.handoff_triggered", "conversation", p.conversa,
          { conversation_id: p.conversa, reason: "low_sentiment", metadata: { original_reason: `${p.marca} pediu` } }),
        linha(EV_FALHA, "message.failed", "message", p.mensagem,
          { message_id: p.mensagem, contact_id: p.contato, contact: p.telefone, erro: { codigo: "send_timeout", titulo: null } }),
        linha(EV_PINO, "message.location_retry_requested", "message", p.mensagem,
          { message_id: p.mensagem, account_id: "conta-da-empresa", provider_conversation_id: `${p.marca}-conversa`, external_id: `${p.telefone}-pino` }),
        linha(EV_DESPACHO, "ai_agent.dispatch_requested", "message", p.mensagem,
          { contact_id: p.contato, channel_session_id: p.sessao, conversation_id: p.conversa, inbound_message_id: p.mensagem }),
      ].join(",\n      ")};
  `);
}

function anonimizar(p: Pessoa): void {
  sql(`select public.fn_lgpd_cascade_redact_contact('${p.org}', '${p.contato}', gen_random_uuid());`);
}

const ENTIDADES = (p: Pessoa) =>
  [p.contato, p.secundario, p.negocio, p.negocioPorVinculo, p.conversa, p.mensagem, p.mensagemNoGrupo]
    .map((e) => `'${e}'`)
    .join(", ");

const DA_PESSOA = (p: Pessoa) => `organization_id = '${p.org}' and entity_id in (${ENTIDADES(p)})`;

/** Quantas linhas ainda têm algo da pessoa, em qualquer coluna de texto do evento. */
function comDadoDaPessoa(p: Pessoa): number {
  return Number(
    sql(`select count(*) from public.event_log
          where ${DA_PESSOA(p)}
            and (payload::text || metadata::text || coalesce(last_error, ''))
                ~ '${p.marca}|${p.telefone}|${DATA_DO_CAMPO}|perguntou|segredo-do-corpo';`),
  );
}

function retrato(p: Pessoa, colunas: string): string {
  return sql(`select concat_ws('|', id, ${colunas}) from public.event_log
               where ${DA_PESSOA(p)} order by id;`);
}

const COLUNAS_DA_FILA = "event_type, status, attempts, consumed_by, next_attempt_at, created_at";
const LINHA_INTEIRA = `${COLUNAS_DA_FILA}, payload, metadata, last_error, updated_at`;

function payload(p: Pessoa, n: number): Record<string, unknown> {
  return JSON.parse(sql(`select payload from public.event_log where id = '${evento(p, n)}';`)) as Record<string, unknown>;
}

function chaves(p: Pessoa, n: number): string[] {
  return Object.keys(payload(p, n)).sort();
}

function eventoDaMensagem(p: Pessoa, mensagem: string, tipo: string): Record<string, unknown> {
  return JSON.parse(
    sql(`select payload from public.event_log
          where organization_id = '${p.org}' and entity_kind = 'message' and entity_id = '${mensagem}' and event_type = '${tipo}';`),
  ) as Record<string, unknown>;
}

/** O bloco que o `update.sh` reaplica, lido do próprio baseline. */
function blocoDoBaseline(): string {
  const baseline = readFileSync("supabase/baseline.sql", "utf8");
  const inicio = baseline.indexOf("-- ---- a anonimização alcança o event_log: quem já estava anonimizado");
  expect(inicio, "bloco da 9932 não encontrado no baseline").toBeGreaterThan(0);
  const proximo = baseline.indexOf("\n-- ---- ", inicio + 10);
  return baseline.slice(inicio, proximo === -1 ? undefined : proximo);
}

let filaAntes = "";
let vizinhoAntes = "";
let deForaAntes = "";
let dadoAntes = 0;
let silencioAntes: Record<string, unknown> = {};

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'lgpd-9932', 'LGPD 9932', 'LGPD 9932'),
             ('${OUTRA_ORG}', 'lgpd-9932-outra', 'Outra', 'Outra');
  `);
  criarGrupo(GRUPO, ORG);
  criarGrupo(GRUPO_DE_FORA, OUTRA_ORG);
  for (const p of [ALVO, VIZINHO, DE_FORA]) {
    criarPessoa(p);
    semearMensagens(p, `segredo-do-corpo de ${p.marca}`, true);
    semearEventos(p);
  }
  dadoAntes = comDadoDaPessoa(ALVO);
  filaAntes = retrato(ALVO, COLUNAS_DA_FILA);
  vizinhoAntes = retrato(VIZINHO, LINHA_INTEIRA);
  deForaAntes = retrato(DE_FORA, LINHA_INTEIRA);
  silencioAntes = payload(ALVO, EV_SILENCIO);
  anonimizar(ALVO);

  // Anonimizado antes dos eventos existirem: o gatilho não passa por ele, só o bloco.
  criarPessoa(JA_ANONIMO);
  anonimizar(JA_ANONIMO);
  semearMensagens(JA_ANONIMO, "[mensagem anonimizada]", false);
  semearEventos(JA_ANONIMO);
});

describe("9932: o que sai, o que fica, e quem não é tocado", () => {
  it("CONTROLE: os emissores reais gravaram mesmo o dado que a redação tem de tirar", () => {
    expect(dadoAntes).toBe(18);
    const doVizinho = eventoDaMensagem(VIZINHO, VIZINHO.mensagem, "message.received");
    expect(doVizinho.body_preview).toBe(`segredo-do-corpo de ${VIZINHO.marca}`);
    expect(doVizinho.external_id).toBe(`${VIZINHO.telefone}@c.us_${VIZINHO.n}`);
    expect(eventoDaMensagem(VIZINHO, VIZINHO.mensagemNoGrupo, "message.group_received").body_preview).toBe(
      `segredo-do-corpo de ${VIZINHO.marca}`,
    );
  });

  it("nenhum texto ou identificador da pessoa fica legível, em nenhuma coluna", () => {
    expect(comDadoDaPessoa(ALVO)).toBe(0);
  });

  it("mensagem: prévia e external_id saem; ids, direção e tipo ficam", () => {
    const direta = eventoDaMensagem(ALVO, ALVO.mensagem, "message.received");
    expect(direta).not.toHaveProperty("body_preview");
    expect(direta).not.toHaveProperty("external_id");
    expect(direta).toMatchObject({ message_id: ALVO.mensagem, conversation_id: ALVO.conversa, contact_id: ALVO.contato, type: "text" });
  });

  it("mensagem de grupo: o evento sai limpo mesmo morando na conversa do grupo", () => {
    const noGrupo = eventoDaMensagem(ALVO, ALVO.mensagemNoGrupo, "message.group_received");
    expect(noGrupo).not.toHaveProperty("body_preview");
    expect(noGrupo).not.toHaveProperty("external_id");
    expect(noGrupo.message_id).toBe(ALVO.mensagemNoGrupo);
  });

  it("Instagram: comentário, DM e botão ficam só com o que não é da pessoa", () => {
    expect(chaves(ALVO, EV_COMENTARIO)).toEqual(["channel_session_id", "contact_id", "media_id"]);
    expect(chaves(ALVO, EV_DM)).toEqual(["channel_session_id", "contact_id", "message_id", "origem"]);
    expect(chaves(ALVO, EV_BOTAO)).toEqual(["botao_id", "channel_session_id", "contact_id", "regra_id"]);
  });

  it("ficha e negócio: as chaves de pessoa saem, service_origin fica", () => {
    expect(chaves(ALVO, EV_TELEFONE)).toEqual([]);
    expect(chaves(ALVO, EV_ETIQUETA)).toEqual(["service_origin"]);
    expect(chaves(ALVO, EV_ANIVERSARIO)).toEqual([]);
    expect(chaves(ALVO, EV_ANONIMIZADO_ANTIGO)).toEqual(["contact_id"]);
    expect(chaves(ALVO, EV_NEGOCIO_CRIADO)).toEqual(["pipeline_id", "service_origin"]);
    expect(chaves(ALVO, EV_NEGOCIO_ETIQUETA)).toEqual([]);
    expect(chaves(ALVO, EV_MENCAO)).toEqual(["conversation_id"]);
    expect(chaves(ALVO, EV_PASSAGEM)).toEqual(["conversation_id", "reason"]);
    expect(chaves(ALVO, EV_FALHA)).toEqual(["contact_id", "erro", "message_id"]);
    expect(chaves(ALVO, EV_PINO)).toEqual(["account_id", "message_id"]);
  });

  it("alcança o secundário da mesclagem e o negócio ligado só por vínculo", () => {
    expect(chaves(ALVO, EV_TELEFONE_DO_SECUNDARIO)).toEqual([]);
    expect(chaves(ALVO, EV_NEGOCIO_POR_VINCULO)).toEqual([]);
  });

  it("a fila não muda: status, tentativas, consumo, próxima tentativa e data são os mesmos", () => {
    expect(retrato(ALVO, COLUNAS_DA_FILA)).toBe(filaAntes);
    expect(sql(`select concat_ws('|', status, attempts, consumed_by, next_attempt_at is not null)
                  from public.event_log where id = '${evento(ALVO, EV_COMENTARIO)}';`)).toBe("pending|2|{automation-rules}|t");
    expect(sql(`select concat_ws('|', status, attempts, consumed_by)
                  from public.event_log where id = '${evento(ALVO, EV_BOTAO)}';`)).toBe("processing|1|{automation-rules}");
  });

  it("a trava de lead-time-triggers segura: a mesma âncora não dispara de novo", () => {
    const depois = payload(ALVO, EV_SILENCIO);
    expect(depois).toEqual(silencioAntes);

    // Como o cron lê: `rule_id` no filtro e `ancora` na chave.
    const lidos = sql(`select concat_ws('|', entity_id, payload->>'ancora') from public.event_log
                        where organization_id = '${ALVO.org}' and event_type = '${GATILHO_SILENCIO}'
                          and payload->>'rule_id' = '${ALVO.regra}' and entity_id = '${ALVO.negocio}';`);
    const jaEmitidos = new Set(
      lidos.split("\n").map((l) => {
        const [lead, ancora] = l.split("|");
        return chaveDeDisparoTemporal(ALVO.regra, lead!, ancora!);
      }),
    );
    expect(naoDisparadosTemporais([{ leadId: ALVO.negocio, ancora: ANCORA }], jaEmitidos, ALVO.regra)).toEqual([]);
  });

  it("a trava de lead-date-field-due segura: sem `valor`, sobra o `rule_id` do ramo antigo, que não rearma", () => {
    expect(chaves(ALVO, EV_DATA_DO_FUNIL)).toEqual(["campo", "dias", "local_date", "pipeline_id", "rule_id"]);
    expect(payload(ALVO, EV_DATA_DO_FUNIL).rule_id).toBe(ALVO.regra);
    // O outro lado da trava: o campo sumiu do negócio, então ele nem é candidato.
    expect(sql(`select custom_fields from public.crm_leads where id = '${ALVO.negocio}';`)).toBe("{}");
  });

  it("o despacho do agente fica inteiro: o circuito de saúde lê contact_id e channel_session_id dele", () => {
    expect(payload(ALVO, EV_DESPACHO)).toEqual({
      contact_id: ALVO.contato,
      channel_session_id: ALVO.sessao,
      conversation_id: ALVO.conversa,
      inbound_message_id: ALVO.mensagem,
    });
  });

  it("CONTROLE: o vizinho da empresa e o contato de outra empresa seguem intactos, até no updated_at", () => {
    expect(retrato(VIZINHO, LINHA_INTEIRA)).toBe(vizinhoAntes);
    expect(retrato(DE_FORA, LINHA_INTEIRA)).toBe(deForaAntes);
    expect(comDadoDaPessoa(VIZINHO)).toBe(dadoAntes);
    expect(comDadoDaPessoa(DE_FORA)).toBe(dadoAntes);
  });

  it("CONTROLE: editar a mensagem de alguém não anonimizado não limpa o evento", () => {
    sql(`update public.messages set body = 'corpo editado' where id = '${VIZINHO.mensagem}';`);
    expect(eventoDaMensagem(VIZINHO, VIZINHO.mensagem, "message.received")).toHaveProperty("body_preview");
    expect(retrato(VIZINHO, LINHA_INTEIRA)).toBe(vizinhoAntes);
  });

  it("quem já estava anonimizado: o bloco do baseline conserta, e reaplicar não toca em nada", () => {
    // O controle: sem o bloco, os eventos dessa pessoa continuam legíveis.
    expect(comDadoDaPessoa(JA_ANONIMO)).toBe(18);
    const filaDoJaAnonimo = retrato(JA_ANONIMO, COLUNAS_DA_FILA);

    sql(blocoDoBaseline());
    expect(comDadoDaPessoa(JA_ANONIMO)).toBe(0);
    expect(retrato(JA_ANONIMO, COLUNAS_DA_FILA)).toBe(filaDoJaAnonimo);
    expect(chaves(JA_ANONIMO, EV_SILENCIO)).toContain("ancora");
    // A mensagem de grupo já redigida, sem remetente no metadata, é alcançada pelo rótulo.
    expect(eventoDaMensagem(JA_ANONIMO, JA_ANONIMO.mensagemNoGrupo, "message.group_received")).not.toHaveProperty("external_id");

    const depois = retrato(JA_ANONIMO, LINHA_INTEIRA);
    sql(blocoDoBaseline());
    expect(retrato(JA_ANONIMO, LINHA_INTEIRA)).toBe(depois);

    // O bloco não alcança quem não foi anonimizado.
    expect(retrato(VIZINHO, LINHA_INTEIRA)).toBe(vizinhoAntes);
    expect(retrato(DE_FORA, LINHA_INTEIRA)).toBe(deForaAntes);
  });
});
