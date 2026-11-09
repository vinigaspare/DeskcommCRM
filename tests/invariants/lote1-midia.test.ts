import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * A MÍDIA DA MENSAGEM SÓ MUDA PELO SERVIDOR (migration 9947).
 *
 * `media_url` diz de onde o servidor baixa a mídia, com a credencial do canal,
 * e `media_storage_path` qual objeto do Storage ele assina. A sessão de um
 * membro não troca nenhuma das duas numa mensagem que existe, e não grava
 * mensagem recebida com endereço de mídia. Ao lado de cada recusa, o caminho
 * legítimo: a sessão segue editando o texto e enviando mensagem com mídia, e o
 * servidor (chave de serviço ou função `security definer`) segue gravando e
 * limpando a mídia.
 */
const ORG = "f4000000-0000-4000-8000-000000000001";
const LEITOR = "f4000000-1111-4000-8000-000000000001";
const ATENDENTE = "f4000000-1111-4000-8000-000000000002";
const GERENTE = "f4000000-1111-4000-8000-000000000003";
const CANAL = "f4000000-2222-4000-8000-000000000001";
const CONTATO = "f4000000-3333-4000-8000-000000000001";
const CONVERSA = "f4000000-4444-4000-8000-000000000001";
const RECEBIDA = "f4000000-5555-4000-8000-000000000001";
const ENVIADA = "f4000000-5555-4000-8000-000000000002";

const CAMINHO = `${ORG}/${CONVERSA}/${RECEBIDA}.jpg`;
const URL_DO_CANAL = "http://localhost:3000/api/files/lote1-midia/ABC.jpg";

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

const alterar = (id: string, set: string) =>
  `with w as (update public.messages set ${set} where id = '${id}' returning 1) select count(*) from w;`;

const inserir = (direcao: "inbound" | "outbound", mediaUrl: string | null) =>
  `with w as (insert into public.messages (organization_id, conversation_id, contact_id, channel_session_id, type, direction, status, sent_at, media_url, media_mime)
     values ('${ORG}', '${CONVERSA}', '${CONTATO}', '${CANAL}', 'image', '${direcao}', '${direcao === "inbound" ? "received" : "sent"}', now(),
             ${mediaUrl === null ? "null" : `'${mediaUrl}'`}, 'image/jpeg') returning 1)
   select count(*) from w;`;

beforeAll(() => {
  const pessoas: Array<[string, string]> = [
    [LEITOR, "viewer"],
    [ATENDENTE, "agent"],
    [GERENTE, "manager"],
  ];
  sql(`
    insert into auth.users (id, email) values
      ${pessoas.map(([id], i) => `('${id}', 'lote1-midia-${i}@invariant.test')`).join(",\n      ")}
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings)
      values ('${ORG}', 'lote1-midia', 'Lote 1 Mídia', 'Lote 1 Mídia', '{"visibility_mode":"all"}');
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ${pessoas.map(([id, papel]) => `('${id}', '${ORG}', '${papel}', now())`).join(",\n      ")};
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${CANAL}', '${ORG}', 'lote1-midia', '\\x00'::bytea);
    insert into public.contacts (id, organization_id, display_name)
      values ('${CONTATO}', '${ORG}', 'Contato fictício');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, assigned_to_user_id, assignee_kind)
      values ('${CONVERSA}', '${ORG}', '${CONTATO}', '${CANAL}', 'open', '${ATENDENTE}', 'user');
    insert into public.messages (id, organization_id, conversation_id, contact_id, channel_session_id, type, direction, status, body, sent_at, media_url, media_mime, media_storage_path)
      values
        ('${RECEBIDA}', '${ORG}', '${CONVERSA}', '${CONTATO}', '${CANAL}', 'image', 'inbound', 'received', 'foto', now(), '${URL_DO_CANAL}', 'image/jpeg', '${CAMINHO}'),
        ('${ENVIADA}', '${ORG}', '${CONVERSA}', '${CONTATO}', '${CANAL}', 'image', 'outbound', 'sent', 'foto enviada', now(), null, 'image/jpeg', '${ORG}/${CONVERSA}/out-${ENVIADA}.jpg');
  `);
});

describe("a sessão não troca a mídia de uma mensagem que existe", () => {
  it.each([ATENDENTE, GERENTE])("%s não troca o endereço da mídia", (quem) => {
    expect(
      erro(() => como(quem, alterar(RECEBIDA, `media_url = 'https://outro.exemplo/api/files/lote1-midia/x.jpg'`))),
    ).toContain("midia_da_mensagem_so_pelo_servidor");
  });

  it.each([ATENDENTE, GERENTE])("%s não limpa o caminho guardado", (quem) => {
    expect(erro(() => como(quem, alterar(RECEBIDA, "media_storage_path = null")))).toContain(
      "midia_da_mensagem_so_pelo_servidor",
    );
  });

  it("nem troca o caminho da mensagem enviada, nem põe endereço nela", () => {
    expect(
      erro(() => como(ATENDENTE, alterar(ENVIADA, `media_storage_path = '${ORG}/${CONVERSA}/outra.jpg'`))),
    ).toContain("midia_da_mensagem_so_pelo_servidor");
    expect(erro(() => como(ATENDENTE, alterar(ENVIADA, `media_url = 'https://outro.exemplo/x.jpg'`)))).toContain(
      "midia_da_mensagem_so_pelo_servidor",
    );
  });

  it("quem só lê também não troca (pela policy ou pela trava)", () => {
    const saida = erro(() => como(LEITOR, alterar(RECEBIDA, "media_storage_path = null")));
    if (saida === "") {
      // A policy filtrou a linha: zero linhas alteradas também é recusa.
      expect(como(LEITOR, alterar(RECEBIDA, "media_storage_path = null"))).toBe("0");
    } else {
      expect(saida).toMatch(/midia_da_mensagem_so_pelo_servidor|row-level security/);
    }
  });

  it("a sessão segue alterando o que não é mídia (guarda de vacuidade)", () => {
    expect(como(ATENDENTE, alterar(RECEBIDA, "body = 'legenda nova'"))).toBe("1");
    // Regravar o mesmo valor não é troca.
    expect(como(ATENDENTE, alterar(RECEBIDA, `media_url = '${URL_DO_CANAL}'`))).toBe("1");
  });
});

describe("a sessão não grava mensagem recebida com endereço de mídia", () => {
  it.each([ATENDENTE, GERENTE])("%s é recusado", (quem) => {
    expect(erro(() => como(quem, inserir("inbound", URL_DO_CANAL)))).toContain(
      "midia_da_mensagem_so_pelo_servidor",
    );
  });

  it("a mensagem enviada com mídia segue nascendo pela sessão", () => {
    expect(como(ATENDENTE, inserir("outbound", "https://cdn.exemplo/foto.jpg"))).toBe("1");
  });
});

describe("o servidor segue gravando e limpando a mídia", () => {
  it("a chave de serviço grava o caminho persistido e troca o endereço", () => {
    expect(comoServidor(alterar(RECEBIDA, `media_storage_path = '${ORG}/${CONVERSA}/novo.jpg'`))).toBe("1");
    expect(comoServidor(alterar(RECEBIDA, "media_url = null, media_storage_path = null"))).toBe("1");
  });

  it("a chave de serviço grava a mensagem recebida com endereço de mídia", () => {
    expect(comoServidor(inserir("inbound", URL_DO_CANAL))).toBe("1");
  });

  it("uma função security definer chamada pela sessão limpa a mídia", () => {
    // O molde das funções de anonimização e de poda: rodam como dono.
    expect(
      sql(`
        begin;
        create function pg_temp.limpar_midia() returns int language sql security definer as
          $f$ with w as (update public.messages set media_url = null, media_storage_path = null
                         where id = '${RECEBIDA}' returning 1) select count(*)::int from w $f$;
        grant execute on function pg_temp.limpar_midia() to authenticated;
        set local role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${ATENDENTE}"}', true) is not null;
        select pg_temp.limpar_midia();
        rollback;
      `)
        .split("\n")
        .filter((l) => /^\d+$/.test(l))
        .at(-1),
    ).toBe("1");
  });
});
