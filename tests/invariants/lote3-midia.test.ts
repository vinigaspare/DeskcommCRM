import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * MÍDIA E FOTO NA PASTA DA EMPRESA (migration 9954).
 *
 * O servidor baixa e assina mídia com a chave de serviço, que ignora a RLS do
 * Storage, decidindo pelo que a linha diz. A sessão de um membro não troca o
 * sentido, o canal nem o tipo de arquivo de uma mensagem que já existe (além
 * do endereço e do caminho, que a 9947 já travava), e só grava a foto do
 * contato dentro da pasta da própria empresa. Ao lado de cada recusa, o
 * caminho legítimo continua aberto: a sessão edita o texto, limpa a foto e
 * grava foto da própria pasta; o servidor grava o que precisa.
 */
const ORG = "fb000000-0000-4000-8000-000000000001";
const OUTRA = "fb000000-0000-4000-8000-000000000002";
const ATENDENTE = "fb000000-1111-4000-8000-000000000001";
const GERENTE = "fb000000-1111-4000-8000-000000000002";
const CANAL = "fb000000-2222-4000-8000-000000000001";
const CANAL_2 = "fb000000-2222-4000-8000-000000000002";
const CONTATO = "fb000000-3333-4000-8000-000000000001";
const CONVERSA = "fb000000-4444-4000-8000-000000000001";
const RECEBIDA = "fb000000-5555-4000-8000-000000000001";
const ENVIADA = "fb000000-5555-4000-8000-000000000002";

const FOTO_DA_EMPRESA = `${ORG}/avatars/${CONTATO}.jpg`;

/** Saída do psql sem as etiquetas de comando (BEGIN, SET, ROLLBACK...). */
function ultimaLinhaDeDado(saida: string): string {
  const linhas = saida
    .split("\n")
    .filter((l) => l !== "" && !/^(BEGIN|SET|ROLLBACK|COMMIT|INSERT \d+ \d+|UPDATE \d+)$/.test(l));
  const ultima = linhas[linhas.length - 1];
  if (ultima === undefined) throw new Error(`saída vazia: ${saida}`);
  return ultima;
}

/** Roda como a sessão da pessoa, dentro de uma transação desfeita no fim. */
function como(usuario: string, corpo: string): string {
  return ultimaLinhaDeDado(
    sql(`
      begin;
      set local role authenticated;
      select 'jwt|' || set_config('request.jwt.claims', '{"sub":"${usuario}"}', true);
      ${corpo}
      rollback;
    `),
  );
}

/** Roda com a chave de serviço, dentro de uma transação desfeita no fim. */
function comoServidor(corpo: string): string {
  return ultimaLinhaDeDado(
    sql(`
      begin;
      set local role service_role;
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

const alterarMensagem = (id: string, set: string) =>
  `with w as (update public.messages set ${set} where id = '${id}' returning 1) select count(*) from w;`;

const alterarFoto = (valor: string | null) =>
  `with w as (update public.contacts set avatar_storage_path = ${valor === null ? "null" : `'${valor}'`}
     where id = '${CONTATO}' returning 1) select count(*) from w;`;

const novoContatoComFoto = (valor: string) =>
  `with w as (insert into public.contacts (organization_id, display_name, avatar_storage_path)
     values ('${ORG}', 'Contato novo fictício', '${valor}') returning 1) select count(*) from w;`;

beforeAll(() => {
  const pessoas: Array<[string, string]> = [
    [ATENDENTE, "agent"],
    [GERENTE, "manager"],
  ];
  sql(`
    insert into auth.users (id, email) values
      ${pessoas.map(([id], i) => `('${id}', 'lote3-midia-${i}@invariant.test')`).join(",\n      ")}
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'lote3-midia', 'Lote 3 Mídia', 'Lote 3 Mídia', '{"visibility_mode":"all"}'),
      ('${OUTRA}', 'lote3-midia-outra', 'Lote 3 Mídia Outra', 'Lote 3 Mídia Outra', '{}');
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ${pessoas.map(([id, papel]) => `('${id}', '${ORG}', '${papel}', now())`).join(",\n      ")};
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${CANAL}', '${ORG}', 'lote3-midia', '\\x00'::bytea),
      ('${CANAL_2}', '${ORG}', 'lote3-midia-2', '\\x00'::bytea);
    insert into public.contacts (id, organization_id, display_name, avatar_storage_path)
      values ('${CONTATO}', '${ORG}', 'Contato fictício', '${FOTO_DA_EMPRESA}');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id, assignee_kind)
      values ('${CONVERSA}', '${ORG}', '${CONTATO}', '${CANAL}', 'open', '${ATENDENTE}', 'user');
    insert into public.messages (id, organization_id, conversation_id, contact_id, channel_session_id, type, direction, status, body, sent_at, media_mime, media_storage_path)
      values
        ('${RECEBIDA}', '${ORG}', '${CONVERSA}', '${CONTATO}', '${CANAL}', 'image', 'inbound', 'received', 'foto', now(), 'image/jpeg', '${ORG}/${CONVERSA}/${RECEBIDA}.jpg'),
        ('${ENVIADA}', '${ORG}', '${CONVERSA}', '${CONTATO}', '${CANAL}', 'document', 'outbound', 'sent', 'arquivo', now(), 'application/pdf', '${ORG}/${CONVERSA}/out-${ENVIADA}.pdf');
  `);
});

describe("a sessão não troca sentido, canal nem tipo de arquivo de mensagem existente", () => {
  it.each([ATENDENTE, GERENTE])("%s não vira a enviada em recebida", (quem) => {
    expect(erro(() => como(quem, alterarMensagem(ENVIADA, "direction = 'inbound'")))).toContain(
      "midia_da_mensagem_so_pelo_servidor",
    );
  });

  it.each([ATENDENTE, GERENTE])("%s não troca o canal", (quem) => {
    expect(erro(() => como(quem, alterarMensagem(RECEBIDA, `channel_session_id = '${CANAL_2}'`)))).toContain(
      "midia_da_mensagem_so_pelo_servidor",
    );
  });

  it.each([ATENDENTE, GERENTE])("%s não troca o tipo de arquivo", (quem) => {
    expect(erro(() => como(quem, alterarMensagem(ENVIADA, "media_mime = 'image/jpeg'")))).toContain(
      "midia_da_mensagem_so_pelo_servidor",
    );
  });

  it("a sessão segue alterando o que não é mídia, e regravar o mesmo valor não é troca", () => {
    expect(como(ATENDENTE, alterarMensagem(RECEBIDA, "body = 'legenda nova'"))).toBe("1");
    expect(
      como(
        ATENDENTE,
        alterarMensagem(RECEBIDA, `direction = 'inbound', channel_session_id = '${CANAL}', media_mime = 'image/jpeg'`),
      ),
    ).toBe("1");
  });

  it("o servidor segue podendo gravar as três", () => {
    expect(
      comoServidor(
        alterarMensagem(ENVIADA, `direction = 'inbound', channel_session_id = '${CANAL_2}', media_mime = 'image/png'`),
      ),
    ).toBe("1");
  });
});

describe("a sessão só grava a foto do contato dentro da pasta da empresa", () => {
  it.each([
    ["a pasta de outra empresa", `${OUTRA}/avatars/${CONTATO}.jpg`],
    ["um caminho sem pasta", `${CONTATO}.jpg`],
    ["escape que a URL normaliza", `${ORG}/avatars/%2e%2e/%2e%2e/${OUTRA}/avatars/x.jpg`],
    ["segmento de volta literal", `${ORG}/avatars/../../${OUTRA}/avatars/x.jpg`],
    ["segmento vazio", `${ORG}//x.jpg`],
    ["barra invertida", `${ORG}/avatars\\\\x.jpg`],
    ["consulta na URL", `${ORG}/avatars/x.jpg?y=1`],
    ["espaço no fim", `${ORG}/avatars/x.jpg `],
  ])("recusa %s", (_nome, caminho) => {
    expect(erro(() => como(ATENDENTE, alterarFoto(caminho)))).toContain("foto_do_contato_fora_da_pasta_da_empresa");
  });

  it("recusa também ao criar o contato com a foto de outra empresa", () => {
    expect(erro(() => como(ATENDENTE, novoContatoComFoto(`${OUTRA}/avatars/x.jpg`)))).toContain(
      "foto_do_contato_fora_da_pasta_da_empresa",
    );
  });

  it("controle: limpar a foto, regravar a mesma e gravar na própria pasta seguem abertos", () => {
    expect(como(ATENDENTE, alterarFoto(null))).toBe("1");
    expect(como(ATENDENTE, alterarFoto(FOTO_DA_EMPRESA))).toBe("1");
    expect(como(ATENDENTE, alterarFoto(`${ORG}/avatars/outra-foto.jpg`))).toBe("1");
    expect(como(ATENDENTE, novoContatoComFoto(`${ORG}/avatars/novo.jpg`))).toBe("1");
  });

  it("controle: editar outro campo do contato não esbarra na trava", () => {
    expect(
      como(
        ATENDENTE,
        `with w as (update public.contacts set display_name = 'Nome novo' where id = '${CONTATO}' returning 1) select count(*) from w;`,
      ),
    ).toBe("1");
  });

  it("o servidor segue gravando a foto sem a régua da sessão", () => {
    expect(comoServidor(alterarFoto(`${ORG}/avatars/${CONTATO}.jpg`))).toBe("1");
    expect(comoServidor(alterarFoto(null))).toBe("1");
  });
});
