import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * A ANONIMIZAÇÃO ALCANÇA O ARQUIVO DE WEBHOOKS (migration 9934).
 *
 * `webhook_events_log` não tem `contact_id`, e o `external_id` do WAHA traz o telefone.
 * A prova é o efeito no banco, pela cascata real: a linha da pessoa perde o que a
 * identifica, a fila de reprocessamento não a traz de volta, e o vizinho e a outra
 * empresa não são tocados.
 */

const id = (n: number) => `99340000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = id(1);
const OUTRA_ORG = id(2);

const ALVO = id(100);
const SECUNDARIO = id(101);
const VIZINHO = id(200);
const LID_CURTO = id(300);
const DE_FORA = id(400);
const CONVERSA = id(110);
const SESSAO = id(111);
const MENSAGEM = id(112);

const FONE = "5511987650001";
const FONE_SEM_NONO = "551187650001";
const FONE_EXTRA = "5511987650002";
const FONE_SECUNDARIO = "5511987650003";
const FONE_VIZINHO = "5511987650004";
const LID = "99340000000100";
const LID_EXTRA = "99340000000122";
const IGSID = "99340000000111";
const EMAIL = "Alvo.9934@exemplo.test";
const HASH_DA_MENSAGEM = "HASHEXATO9934";

const L = {
  mensagem: id(1000),
  jaEsvaziada: id(1001),
  semNonoDigito: id(1002),
  lid: id(1003),
  idExato: id(1004),
  foneExtra: id(1005),
  lidExtra: id(1006),
  secundario: id(1007),
  captacao: id(1008),
  nuvemshop: id(1009),
  identidadeSocial: id(1010),
  naFila: id(1011),
  vizinho: id(1020),
  vizinhoNaFila: id(1021),
  outraEmpresa: id(1030),
};

interface Linha {
  id: string;
  org?: string;
  provider?: string;
  evento?: string;
  externalId?: string | null;
  corpo?: string | null;
  status?: string;
  erro?: string | null;
  esvaziada?: boolean;
}

const literal = (v: string | null | undefined) => (v == null ? "null" : `'${v}'`);

function arquivar(l: Linha): string {
  const corpo = l.esvaziada ? null : (l.corpo ?? '{"event":"message.any"}');
  const parsed = corpo === null ? null : `${JSON.stringify({ corpo })}`;
  return `
    insert into public.webhook_events_log
      (id, organization_id, provider, event_type, external_id, raw_body, payload_parsed, headers,
       valid_signature, status, error_message, archived_at, received_at)
    values ('${l.id}', '${l.org ?? ORG}', '${l.provider ?? "waha"}', '${l.evento ?? "message.any"}',
      ${literal(l.externalId)}, ${literal(corpo)}, ${parsed === null ? "null" : `'${parsed}'::jsonb`},
      ${l.esvaziada ? "null" : `'{"x-origem":"prova"}'::jsonb`},
      true, '${l.status ?? "processed"}', ${literal(l.erro)},
      ${l.esvaziada ? "'2026-10-01T00:00:00Z'" : "null"}, '2026-11-01T10:00:00Z');`;
}

interface Retrato {
  provider: string;
  event_type: string;
  external_id: string | null;
  raw_body: string | null;
  payload_parsed: unknown;
  headers: unknown;
  valid_signature: boolean;
  status: string;
  error_message: string | null;
  archived_at: string | null;
  received_at: string;
}

const retrato = (linha: string) =>
  JSON.parse(sql(`select to_jsonb(w) from public.webhook_events_log w where id = '${linha}'`).trim()) as Retrato;

const LINHAS: Linha[] = [
  { id: L.mensagem, externalId: `false_${FONE}@c.us_AAA`, corpo: `{"from":"${FONE}@c.us","body":"segredo"}` },
  { id: L.jaEsvaziada, externalId: `false_${FONE}@c.us_BBB`, esvaziada: true },
  { id: L.semNonoDigito, externalId: `false_${FONE_SEM_NONO}@c.us_CCC`, corpo: "{}" },
  { id: L.lid, externalId: `false_${LID}@lid_DDD`, corpo: `{"from":"${LID}@lid"}` },
  { id: L.idExato, externalId: HASH_DA_MENSAGEM, corpo: "{}" },
  { id: L.foneExtra, externalId: `false_${FONE_EXTRA}@c.us_EEE`, corpo: "{}" },
  { id: L.lidExtra, externalId: `false_${LID_EXTRA}@lid_FFF`, corpo: "{}" },
  { id: L.secundario, externalId: `false_${FONE_SECUNDARIO}@c.us_GGG`, corpo: "{}" },
  {
    id: L.captacao,
    provider: "generic",
    evento: "lead_capture.received",
    externalId: null,
    corpo: `{"email":"${EMAIL.toLowerCase()}","nome":"Fictícia"}`,
  },
  {
    id: L.nuvemshop,
    provider: "nuvemshop",
    evento: "order/created",
    externalId: "pedido-9934",
    corpo: `{"customer":{"email":"${EMAIL}"}}`,
  },
  {
    id: L.identidadeSocial,
    provider: "generic",
    evento: "instagram.message",
    externalId: null,
    corpo: `{"sender":{"id":"${IGSID}"}}`,
  },
  {
    id: L.naFila,
    externalId: `false_${FONE}@c.us_HHH`,
    corpo: `{"from":"${FONE}@c.us"}`,
    status: "error",
    erro: "transitoria: banco fora",
  },
  { id: L.vizinho, externalId: `false_${FONE_VIZINHO}@c.us_III`, corpo: `{"from":"${FONE_VIZINHO}@c.us"}` },
  {
    id: L.vizinhoNaFila,
    externalId: `false_${FONE_VIZINHO}@c.us_JJJ`,
    corpo: `{"from":"${FONE_VIZINHO}@c.us"}`,
    status: "error",
    erro: "transitoria: banco fora",
  },
  // Mesmo telefone do alvo, em outra empresa: é outro titular.
  { id: L.outraEmpresa, org: OUTRA_ORG, externalId: `false_${FONE}@c.us_KKK`, corpo: `{"from":"${FONE}@c.us"}` },
];

const avisosAbertos = () =>
  sql(`select count(*) from public.agent_inbox_items where organization_id = '${ORG}'`).trim();

let vizinhoAntes: Retrato;
let vizinhoNaFilaAntes: Retrato;
let outraEmpresaAntes: Retrato;
let mensagemAntes: Retrato;
let avisosAntes: string;

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'lgpd-9934', 'LGPD 9934', 'LGPD 9934'),
             ('${OUTRA_ORG}', 'lgpd-9934-outra', 'Outra', 'Outra');
    insert into public.contacts (id, organization_id, name, display_name, phone_number, source_metadata, email, social_identity)
      values ('${ALVO}', '${ORG}', 'Fictícia', 'Fictícia', '+${FONE}', '{"waha_lid":"${LID}@lid"}', '${EMAIL}', 'instagram:account:${IGSID}'),
             ('${VIZINHO}', '${ORG}', 'Vizinha', 'Vizinha', '+${FONE_VIZINHO}', '{}', null, null),
             ('${DE_FORA}', '${OUTRA_ORG}', 'De fora', 'De fora', '+${FONE}', '{}', null, null);
    insert into public.contacts (id, organization_id, name, display_name, phone_number, is_merged_into, merged_at)
      values ('${SECUNDARIO}', '${ORG}', 'Secundária', 'Secundária', '+${FONE_SECUNDARIO}', '${ALVO}', now());
    insert into public.contact_phones (organization_id, contact_id, phone_number, tipo, wa_lid)
      values ('${ORG}', '${ALVO}', '+${FONE_EXTRA}', 'celular', '${LID_EXTRA}');
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${SESSAO}', '${ORG}', 'lgpd-9934-${SESSAO}', '\\x00'::bytea);
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${CONVERSA}', '${ORG}', '${ALVO}', '${SESSAO}', 'open');
    insert into public.messages (id, organization_id, conversation_id, contact_id, channel_session_id, direction, type, body, external_id, status)
      values ('${MENSAGEM}', '${ORG}', '${CONVERSA}', '${ALVO}', '${SESSAO}', 'inbound', 'text', 'segredo', '${HASH_DA_MENSAGEM}', 'received');
  `);
  sql(LINHAS.map(arquivar).join("\n"));
  vizinhoAntes = retrato(L.vizinho);
  vizinhoNaFilaAntes = retrato(L.vizinhoNaFila);
  outraEmpresaAntes = retrato(L.outraEmpresa);
  mensagemAntes = retrato(L.mensagem);
  avisosAntes = avisosAbertos();
  sql(`select public.fn_lgpd_cascade_redact_contact('${ORG}', '${ALVO}', gen_random_uuid());`);
});

describe("9934: o arquivo de webhooks depois de anonimizar", () => {
  it("CONTROLE: a linha tinha mesmo o dado que a redação tem de tirar", () => {
    expect(mensagemAntes.external_id).toContain(FONE);
    expect(mensagemAntes.raw_body).toContain(FONE);
    expect(mensagemAntes.payload_parsed).not.toBeNull();
    expect(mensagemAntes.headers).not.toBeNull();
    expect(mensagemAntes.archived_at).toBeNull();
  });

  it("nenhuma coluna de nenhuma linha da pessoa guarda telefone, lid, e-mail ou identidade social", () => {
    const termos = [FONE, FONE_SEM_NONO, FONE_EXTRA, FONE_SECUNDARIO, LID, LID_EXTRA, IGSID, EMAIL.toLowerCase()];
    const ids = LINHAS.filter((l) => ![L.vizinho, L.vizinhoNaFila, L.outraEmpresa].includes(l.id)).map((l) => l.id);
    for (const linha of ids) {
      const texto = JSON.stringify(retrato(linha)).toLowerCase();
      for (const termo of termos) expect(texto, `${linha} ainda tem ${termo}`).not.toContain(termo);
    }
  });

  it("linha da mensagem: corpo, payload, cabeçalhos e external_id saem, e o carimbo diz quando", () => {
    const r = retrato(L.mensagem);
    expect(r.raw_body).toBeNull();
    expect(r.payload_parsed).toBeNull();
    expect(r.headers).toBeNull();
    expect(r.external_id).toBeNull();
    expect(r.archived_at).not.toBeNull();
  });

  it("o índice forense fica: provedor, tipo, horário, assinatura e desfecho", () => {
    expect(retrato(L.mensagem)).toMatchObject({
      provider: mensagemAntes.provider,
      event_type: mensagemAntes.event_type,
      received_at: mensagemAntes.received_at,
      valid_signature: mensagemAntes.valid_signature,
      status: "processed",
      error_message: null,
    });
  });

  it("linha que a retenção já esvaziou: o telefone do external_id sai, e o carimbo antigo fica", () => {
    const r = retrato(L.jaEsvaziada);
    expect(r.external_id).toBeNull();
    expect(new Date(r.archived_at ?? "").toISOString()).toBe("2026-10-01T00:00:00.000Z");
  });

  it.each([
    ["variante sem o nono dígito", L.semNonoDigito],
    ["wa_lid", L.lid],
    ["external_id exato da mensagem, sem telefone nele", L.idExato],
    ["telefone extra", L.foneExtra],
    ["wa_lid do telefone extra", L.lidExtra],
    ["telefone do secundário da mesclagem", L.secundario],
  ])("alcança pela %s", (_nome, linha) => {
    const r = retrato(linha);
    expect(r.external_id).toBeNull();
    expect(r.raw_body).toBeNull();
    expect(r.archived_at).not.toBeNull();
  });

  it("captação e identidade social: acha pelo corpo, sem external_id para olhar", () => {
    for (const linha of [L.captacao, L.identidadeSocial]) {
      const r = retrato(linha);
      expect(r.raw_body).toBeNull();
      expect(r.payload_parsed).toBeNull();
    }
  });

  it("e-mail casa sem diferenciar maiúscula", () => {
    expect(retrato(L.nuvemshop).raw_body).toBeNull();
  });

  it("fora do WAHA o external_id fica: é a chave que descarta a reentrega", () => {
    expect(retrato(L.nuvemshop).external_id).toBe("pedido-9934");
  });

  it("a linha na fila de reprocessamento sai dela, sem abrir aviso na Central", () => {
    const r = retrato(L.naFila);
    expect(r.status).toBe("dead");
    expect(r.error_message).toBe("contato_anonimizado");
    const naFila = sql(`
      select count(*) from public.webhook_events_log
       where id = '${L.naFila}' and provider = 'waha' and status = 'error' and error_message like 'transitoria:%'`);
    expect(naFila.trim()).toBe("0");
    expect(avisosAbertos()).toBe(avisosAntes);
  });

  it("CONTROLE: o vizinho da empresa fica intacto, inclusive na fila", () => {
    expect(retrato(L.vizinho)).toEqual(vizinhoAntes);
    expect(retrato(L.vizinhoNaFila)).toEqual(vizinhoNaFilaAntes);
  });

  it("CONTROLE: o mesmo telefone em outra empresa é outro titular, e fica intacto", () => {
    expect(retrato(L.outraEmpresa)).toEqual(outraEmpresaAntes);
  });

  it("CONTROLE: identificador curto não casa com o resto do arquivo", () => {
    // Sem o piso de tamanho, '98765' casaria com este telefone de outra pessoa.
    sql(`
      insert into public.contacts (id, organization_id, name, display_name, source_metadata)
        values ('${LID_CURTO}', '${ORG}', 'Curta', 'Curta', '{"waha_lid":"98765@lid"}');`);
    sql(arquivar({ id: id(1040), externalId: "false_5511987659999@c.us_LLL", corpo: "{}" }));
    sql(`select public.fn_lgpd_cascade_redact_contact('${ORG}', '${LID_CURTO}', gen_random_uuid());`);
    expect(retrato(id(1040)).external_id).toBe("false_5511987659999@c.us_LLL");
  });

  it("a sessão do navegador não executa as funções", () => {
    for (const papel of ["anon", "authenticated"]) {
      for (const f of [
        "public.fn_redigir_arquivo_de_webhook(uuid, uuid[], text[])",
        "public.fn_contato_anonimizado_redige_arquivo_de_webhook()",
      ]) {
        expect(sql(`select has_function_privilege('${papel}', '${f}', 'execute')`).trim()).toBe("f");
      }
    }
  });
});
