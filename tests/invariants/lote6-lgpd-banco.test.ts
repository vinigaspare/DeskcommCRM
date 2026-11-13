/**
 * Lote 6, frente lgpd-banco (migration 9972), contra Postgres real com o
 * `baseline.sql` aplicado. A anonimização é a RPC de verdade
 * (`fn_lgpd_cascade_redact_contact`), e os gatilhos disparam dentro dela.
 *
 * 1. O retorno agendado (`cron_jobs`) perde motivo, promessa, data prometida e
 *    resumo da conversa, e o que ainda ia disparar é cancelado. A cópia na fila
 *    de turnos (`job_queue`, `followup_turn`) perde os mesmos campos, sem mudar
 *    de estado. O vizinho não muda.
 * 2. A virada grava a intenção de retirar do Google só o evento que o CRM
 *    publicou para o titular (`calendar_google_retiradas`), com um minuto de
 *    folga; o de identidade alheia, o sem Google e os do vizinho ficam de fora.
 * 3. `fn_google_enfileirar_retiradas` por conexão (o desconectar) alcança todos
 *    os eventos publicados nela, menos o cancelado cuja remoção o Google já
 *    reconheceu, e reabre a intenção já concluída; o navegador não a chama.
 * 4. A tabela é só do servidor e só aceita ponteiro da mesma empresa.
 * 5. O bloco do fim do baseline acerta quem já estava anonimizado e, reaplicado,
 *    não reabre o que a rodada concluiu.
 *
 * Só dado fictício.
 */
import { readFileSync } from "node:fs";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { countAs, GOV_AGENT_A, GOV_ORG, seedGov } from "./gov-helpers";

const PORTA = process.env.TEST_DB_PORT ?? "54329";
const pool = new pg.Pool({
  connectionString: `postgres://postgres:postgres@127.0.0.1:${PORTA}/postgres`,
  max: 4,
});

const id = (grupo: string, n: number) => `fb630000-${grupo}-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = id("0000", 1);
const OUTRA_ORG = id("0000", 2);
const DONO = id("1111", 1);
const ALVO = id("2222", 1);
const VIZINHO = id("2222", 2);
const DE_FORA = id("2222", 3);
const CONEXAO = id("3333", 1);
const CONEXAO_DE_FORA = id("3333", 2);
const AP_PUBLICADO = id("4444", 1);
const AP_REMOVIDO = id("4444", 2);
const AP_ALHEIO = id("4444", 3);
const AP_DO_VIZINHO = id("4444", 4);
const AP_SEM_GOOGLE = id("4444", 5);
const CAL = "agenda.atendente@exemplo.test";

const CAMPOS = ["reason", "promise", "promised_at", "context_snapshot"];
const PAYLOAD = {
  reason: "Fulana pediu retorno",
  promise: "Te mando o orçamento amanhã",
  promised_at: "2026-11-20T12:00:00Z",
  context_snapshot: "Fulana falou da dor nas costas",
  source: "agent",
};

const eventoDoCrm = (ap: string) => `deskcommapp${ap.replace(/-/g, "")}`;

async function q<T extends pg.QueryResultRow = Record<string, unknown>>(texto: string, params: unknown[] = []) {
  return (await pool.query<T>(texto, params)).rows;
}

async function anonimizar(org: string, contato: string): Promise<void> {
  await q(`select public.fn_lgpd_cascade_redact_contact($1, $2, gen_random_uuid())`, [org, contato]);
}

async function compromisso(
  ap: string,
  org: string,
  contato: string,
  conexao: string | null,
  evento: string | null,
  extra: { cancelado?: boolean; hora: number },
): Promise<void> {
  await q(
    `insert into public.calendar_appointments
       (id, organization_id, contact_id, owner_user_id, title, starts_at, ends_at, status, cancelled_at,
        google_connection_id, google_calendar_id, google_event_id)
     values ($1, $2, $3, $4, 'Consulta da Fulana', $5::timestamptz, $5::timestamptz + interval '1 hour',
             $6, case when $6 = 'cancelled' then now() else null end,
             $7, case when $7::uuid is null then null else $8 end, $9)`,
    [
      ap,
      org,
      contato,
      DONO,
      `2026-12-0${extra.hora}T14:00:00Z`,
      extra.cancelado ? "cancelled" : "confirmed",
      conexao,
      CAL,
      evento,
    ],
  );
  // O cancelado cuja remoção o Google já reconheceu: a rodada do Google grava a
  // revisão sincronizada pela chave de serviço (o insert sempre nasce 1 × 0).
  if (extra.cancelado)
    await q(
      `update public.calendar_appointments set google_synced_local_revision = google_local_revision where id = $1`,
      [ap],
    );
}

async function semearRetorno(org: string, contato: string): Promise<void> {
  await q(
    `insert into public.cron_jobs (organization_id, contact_id, kind, job_kind, payload, next_run_at)
       values ($1, $2, 'at', 'followup_turn', $3::jsonb, now() + interval '1 day')`,
    [org, contato, JSON.stringify(PAYLOAD)],
  );
  await q(
    `insert into public.job_queue (organization_id, contact_id, kind, payload, status)
       values ($1, $2, 'followup_turn', $3::jsonb, 'pending'),
              ($1, $2, 'inbound_turn', $3::jsonb, 'done')`,
    [org, contato, JSON.stringify({ ...PAYLOAD, mode: "agent" })],
  );
}

async function retornos(contato: string) {
  return q<{ payload: Record<string, unknown>; enabled: boolean; cancel_reason: string | null; cancelado: boolean }>(
    `select payload, enabled, cancel_reason, cancelled_at is not null as cancelado
       from public.cron_jobs where contact_id = $1`,
    [contato],
  );
}

async function fila(contato: string) {
  return q<{ kind: string; payload: Record<string, unknown>; status: string }>(
    `select kind, payload, status from public.job_queue where contact_id = $1 order by kind`,
    [contato],
  );
}

async function retiradas(org: string) {
  return q<{
    appointment_id: string | null;
    external_event_id: string;
    motivo: string;
    adiada: boolean;
    resultado: string | null;
  }>(
    `select appointment_id, external_event_id, motivo, proxima_em > now() as adiada, resultado
       from public.calendar_google_retiradas where organization_id = $1 order by external_event_id`,
    [org],
  );
}

/** O bloco do fim do arquivo, lido do próprio baseline (é o que o `update.sh` reaplica). */
function blocoDoAcerto(): string {
  const baseline = readFileSync("supabase/baseline.sql", "utf8");
  const inicio = baseline.indexOf("-- ---- anonimização no banco: quem já estava anonimizado");
  expect(inicio, "bloco de acerto da 9972 não encontrado no baseline").toBeGreaterThan(0);
  const fim = baseline.indexOf("-- ---- fim: anonimização no banco, quem já estava anonimizado", inicio);
  expect(fim).toBeGreaterThan(inicio);
  return baseline.slice(inicio, fim);
}

beforeAll(async () => {
  seedGov();
  await q(`insert into auth.users (id, email) values ($1, 'lote6-lgpd-banco@invariant.test') on conflict do nothing`, [DONO]);
  await q(
    `insert into public.organizations (id, slug, legal_name, display_name)
       values ($1, 'fb63-org', 'Org Fictícia', 'Org Fictícia'), ($2, 'fb63-outra', 'Outra', 'Outra')
     on conflict (id) do nothing`,
    [ORG, OUTRA_ORG],
  );
  await q(
    `insert into public.contacts (id, organization_id, name, display_name)
       values ($1, $3, 'Fulana Fictícia', 'Fulana Fictícia'),
              ($2, $3, 'Beltrana Fictícia', 'Beltrana Fictícia'),
              ($4, $5, 'Sicrana Fictícia', 'Sicrana Fictícia')`,
    [ALVO, VIZINHO, ORG, DE_FORA, OUTRA_ORG],
  );
  await q(
    `insert into public.calendar_connections (id, organization_id, user_id, account_email, status)
       values ($1, $2, $3, $4, 'healthy'), ($5, $6, $3, $4, 'healthy')`,
    [CONEXAO, ORG, DONO, CAL, CONEXAO_DE_FORA, OUTRA_ORG],
  );
  await compromisso(AP_PUBLICADO, ORG, ALVO, CONEXAO, eventoDoCrm(AP_PUBLICADO), { hora: 1 });
  await compromisso(AP_REMOVIDO, ORG, VIZINHO, CONEXAO, eventoDoCrm(AP_REMOVIDO), { hora: 2, cancelado: true });
  await compromisso(AP_ALHEIO, ORG, ALVO, CONEXAO, "evento-que-o-crm-nao-cunhou", { hora: 3 });
  await compromisso(AP_DO_VIZINHO, ORG, VIZINHO, CONEXAO, eventoDoCrm(AP_DO_VIZINHO), { hora: 4 });
  await compromisso(AP_SEM_GOOGLE, ORG, ALVO, null, null, { hora: 5 });
  await semearRetorno(ORG, ALVO);
  await semearRetorno(ORG, VIZINHO);
});

afterAll(async () => {
  await pool.end();
});

describe("1. retorno agendado e fila de turnos do anonimizado", () => {
  it("CONTROLE: antes da anonimização o payload tem os quatro campos e o retorno está vivo", async () => {
    const [r] = await retornos(ALVO);
    expect(Object.keys(r!.payload)).toEqual(expect.arrayContaining(CAMPOS));
    expect(r!.enabled).toBe(true);
  });

  it("anonimizar tira os quatro campos do retorno, mantém `source` e cancela o retorno vivo", async () => {
    await anonimizar(ORG, ALVO);
    const [r] = await retornos(ALVO);
    for (const campo of CAMPOS) expect(r!.payload).not.toHaveProperty(campo);
    expect(r!.payload.source).toBe("agent");
    expect(r!.enabled).toBe(false);
    expect(r!.cancelado).toBe(true);
    expect(r!.cancel_reason).toBe("contato_anonimizado");
  });

  it("a cópia em `job_queue` do turno de follow-up perde os campos e segue no mesmo estado", async () => {
    const linhas = await fila(ALVO);
    const retorno = linhas.find((l) => l.kind === "followup_turn");
    const entrada = linhas.find((l) => l.kind === "inbound_turn");
    for (const campo of CAMPOS) expect(retorno!.payload).not.toHaveProperty(campo);
    expect(retorno!.payload.mode).toBe("agent");
    expect(retorno!.status).toBe("pending");
    // Outro tipo de turno não é recortado por este passo.
    expect(entrada!.status).toBe("done");
  });

  it("o vizinho da mesma empresa não muda", async () => {
    const [r] = await retornos(VIZINHO);
    expect(r!.payload).toEqual(PAYLOAD);
    expect(r!.enabled).toBe(true);
    const retorno = (await fila(VIZINHO)).find((l) => l.kind === "followup_turn");
    expect(retorno!.payload.reason).toBe(PAYLOAD.reason);
  });
});

describe("2. a virada grava a intenção de retirar do Google", () => {
  it("só o evento que o CRM publicou para o titular, adiado em um minuto", async () => {
    const linhas = await retiradas(ORG);
    expect(linhas).toEqual([
      {
        appointment_id: AP_PUBLICADO,
        external_event_id: eventoDoCrm(AP_PUBLICADO),
        motivo: "contato_anonimizado",
        adiada: true,
        resultado: null,
      },
    ]);
  });

  it("a linha não guarda dado da pessoa: só identificadores", async () => {
    const colunas = await q<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'calendar_google_retiradas' order by ordinal_position`,
    );
    expect(colunas.map((c) => c.column_name)).toEqual([
      "id",
      "organization_id",
      "connection_id",
      "appointment_id",
      "external_calendar_id",
      "external_event_id",
      "motivo",
      "tentativas",
      "proxima_em",
      "resultado",
      "criada_em",
      "concluida_em",
    ]);
  });
});

describe("3. fn_google_enfileirar_retiradas por conexão (o desconectar)", () => {
  it("alcança todo evento publicado na conexão e reabre a intenção concluída", async () => {
    await q(`update public.calendar_google_retiradas set resultado = 'retirado', concluida_em = now() where organization_id = $1`, [ORG]);
    const [contagem] = await q<{ n: number }>(
      `select public.fn_google_enfileirar_retiradas($1, 'agenda_desconectada', array[$2]::uuid[], null) as n`,
      [ORG, CONEXAO],
    );
    expect(contagem!.n).toBe(2);
    const linhas = await retiradas(ORG);
    // Ordem pelo id do evento: o do titular (…0001) vem antes do do vizinho (…0004).
    expect(linhas.map((l) => [l.appointment_id, l.motivo, l.resultado, l.adiada])).toEqual([
      [AP_PUBLICADO, "agenda_desconectada", null, false],
      [AP_DO_VIZINHO, "agenda_desconectada", null, false],
    ]);
  });

  it("recusa chamada sem recorte", async () => {
    await expect(q(`select public.fn_google_enfileirar_retiradas($1, 'agenda_desconectada', null, null)`, [ORG])).rejects.toThrow(
      /sem recorte/,
    );
  });

  it("o navegador não chama a função; o servidor chama", async () => {
    const assinatura = "public.fn_google_enfileirar_retiradas(uuid, text, uuid[], uuid)";
    const [p] = await q<{ anon: boolean; auth: boolean; srv: boolean }>(
      `select has_function_privilege('anon', $1, 'execute') as anon,
              has_function_privilege('authenticated', $1, 'execute') as auth,
              has_function_privilege('service_role', $1, 'execute') as srv`,
      [assinatura],
    );
    expect(p).toEqual({ anon: false, auth: false, srv: true });
  });
});

describe("4. calendar_google_retiradas é só do servidor", () => {
  it("RLS ligada e nenhuma policy", async () => {
    const [t] = await q<{ rls: boolean; policies: number }>(
      `select relrowsecurity as rls,
              (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'calendar_google_retiradas') as policies
         from pg_class where oid = 'public.calendar_google_retiradas'::regclass`,
    );
    expect(t).toEqual({ rls: true, policies: 0 });
  });

  it("anon e authenticated sem privilégio; service_role lê e escreve", async () => {
    for (const priv of ["select", "insert", "update", "delete"]) {
      const [p] = await q<{ navegador: boolean; srv: boolean }>(
        `select bool_and(not has_table_privilege(r, 'public.calendar_google_retiradas', $1)) as navegador,
                has_table_privilege('service_role', 'public.calendar_google_retiradas', $1) as srv
           from unnest(array['anon', 'authenticated']) r`,
        [priv],
      );
      expect(p).toEqual({ navegador: true, srv: true });
    }
  });

  it("authenticated com JWT da própria organização também é recusado", () => {
    expect(() =>
      countAs(GOV_AGENT_A, `select count(*) from public.calendar_google_retiradas where organization_id = '${GOV_ORG}';`),
    ).toThrow();
  });

  it("ponteiro para conexão de outra empresa é recusado", async () => {
    await expect(
      q(
        `insert into public.calendar_google_retiradas
           (organization_id, connection_id, external_calendar_id, external_event_id, motivo)
         values ($1, $2, 'cal', 'evento-de-outra-empresa', 'agenda_desconectada')`,
        [ORG, CONEXAO_DE_FORA],
      ),
    ).rejects.toThrow();
  });
});

describe("5. o acerto de quem já estava anonimizado", () => {
  it("devolve o estado da virada a quem ficou para trás, e reaplicar não reabre o concluído", async () => {
    // Quem foi anonimizado antes desta migration: payload inteiro, retorno vivo,
    // nenhuma intenção de retirada.
    await q(`update public.cron_jobs set payload = $2::jsonb, enabled = true, cancelled_at = null, cancel_reason = null
              where contact_id = $1`, [ALVO, JSON.stringify(PAYLOAD)]);
    await q(`update public.job_queue set payload = $2::jsonb where contact_id = $1 and kind = 'followup_turn'`, [
      ALVO,
      JSON.stringify(PAYLOAD),
    ]);
    await q(`delete from public.calendar_google_retiradas where organization_id = $1`, [ORG]);

    await q(blocoDoAcerto());

    const [r] = await retornos(ALVO);
    for (const campo of CAMPOS) expect(r!.payload).not.toHaveProperty(campo);
    expect(r!.enabled).toBe(false);
    expect(r!.cancel_reason).toBe("contato_anonimizado");
    const retorno = (await fila(ALVO)).find((l) => l.kind === "followup_turn");
    for (const campo of CAMPOS) expect(retorno!.payload).not.toHaveProperty(campo);
    const [vizinho] = await retornos(VIZINHO);
    expect(vizinho!.payload).toEqual(PAYLOAD);

    const linhas = await retiradas(ORG);
    expect(linhas.map((l) => [l.appointment_id, l.motivo])).toEqual([[AP_PUBLICADO, "contato_anonimizado"]]);

    await q(`update public.calendar_google_retiradas set resultado = 'retirado', concluida_em = now() where organization_id = $1`, [ORG]);
    await q(blocoDoAcerto());
    expect((await retiradas(ORG)).map((l) => l.resultado)).toEqual(["retirado"]);
  });
});
