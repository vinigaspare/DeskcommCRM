/**
 * Lote 7, frente pequena, contra Postgres real com o `baseline.sql` aplicado.
 *
 * Confirmação de compromisso pela IA (decisão do dono em 13/11/2026, fixada
 * sem mudar comportamento). A IA escreve pelo servidor, sem sessão de pessoa
 * (`auth.uid()` vazio), e o caminho dela é `fn_appointment_change`, o mesmo
 * que `crm_confirm_appointment` usa pelo handler de agendamentos.
 *
 * 1. Compromisso COMUM que aguardava confirmação: a fala do cliente basta, e a
 *    confirmação pelo servidor vale.
 * 2. SERVIÇO com aprovação da equipe: a confirmação pelo servidor é recusada e
 *    a reserva continua aguardando; uma pessoa da equipe confirma.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PORTA = process.env.TEST_DB_PORT ?? "54329";
const pool = new pg.Pool({
  connectionString:
    process.env.TEST_DATABASE_URL ?? `postgres://postgres:postgres@127.0.0.1:${PORTA}/postgres`,
  max: 4,
});

const ORG = "fb710000-0000-4000-8000-000000000001";
const GERENTE = "fb710000-1111-4000-8000-000000000001";
const CONTATO_COMUM = "fb710000-2222-4000-8000-000000000001";
const CONTATO_SERVICO = "fb710000-2222-4000-8000-000000000002";
const TIPO_COMUM = "fb710000-3333-4000-8000-000000000001";
const TIPO_SERVICO = "fb710000-3333-4000-8000-000000000002";
const COMPROMISSO_COMUM = "fb710000-4444-4000-8000-000000000001";

// Próxima terça-feira às 17:00Z (14:00 em São Paulo), no relógio real: a grade
// do serviço é de terça às 14:00 e a data não vence no CI.
const terca = new Date();
terca.setUTCHours(0, 0, 0, 0);
terca.setUTCDate(terca.getUTCDate() + ((2 - terca.getUTCDay() + 7) % 7 || 7));
const INICIO = `${terca.toISOString().slice(0, 10)}T17:00:00Z`;
const FIM = `${terca.toISOString().slice(0, 10)}T17:40:00Z`;

type Linha = Record<string, unknown>;

/** Como a IA chama: papel do servidor, sem pessoa na sessão. */
async function comoServidor<T>(run: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("set local role service_role");
    await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role: "service_role" })]);
    const r = await run(db);
    await db.query("commit");
    return r;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}

/** Como a equipe chama pela tela: pessoa autenticada. Desfeito no fim. */
async function comoGerente<T>(run: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ sub: GERENTE, role: "authenticated", aal: "aal1" }),
    ]);
    return await run(db);
  } finally {
    await db.query("rollback");
    db.release();
  }
}

async function compromisso(id: string): Promise<Linha> {
  const { rows } = await pool.query<Linha>("select * from public.calendar_appointments where id = $1", [id]);
  return rows[0]!;
}

async function confirmar(db: pg.PoolClient, id: string, revision: unknown): Promise<Linha> {
  const { rows } = await db.query<{ r: Linha }>("select public.fn_appointment_change($1,$2,$3,$4) r", [
    ORG,
    id,
    revision,
    { status: "confirmed" },
  ]);
  return rows[0]!.r;
}

beforeAll(async () => {
  await pool.query(
    "insert into public.organizations(id,slug,legal_name,display_name) values($1,'lote7-pequena','Clínica fictícia','Clínica fictícia') on conflict (id) do nothing",
    [ORG],
  );
  await pool.query("insert into auth.users(id,email) values($1,'gerente-fb71@example.test') on conflict (id) do nothing", [GERENTE]);
  await pool.query(
    "insert into public.user_organizations(organization_id,user_id,role,accepted_at) values($1,$2,'manager',now()) on conflict do nothing",
    [ORG, GERENTE],
  );
  for (const id of [CONTATO_COMUM, CONTATO_SERVICO]) {
    await pool.query(
      "insert into public.contacts(id,organization_id,display_name) values($1,$2,'Cliente fictício') on conflict (id) do nothing",
      [id, ORG],
    );
  }
  // Tipo comum que exige confirmação: o compromisso nasce aguardando o cliente.
  await pool.query(
    "insert into public.calendar_event_types(id,organization_id,name,slug,duration_minutes,requires_confirmation) values($1,$2,'Consulta fictícia','consulta-fb71',40,true) on conflict (id) do nothing",
    [TIPO_COMUM, ORG],
  );
  await pool.query(
    "insert into public.calendar_appointments(id,organization_id,event_type_id,contact_id,title,starts_at,ends_at,status) values($1,$2,$3,$4,'Consulta fictícia',$5,$6,'pending') on conflict (id) do nothing",
    [COMPROMISSO_COMUM, ORG, TIPO_COMUM, CONTATO_COMUM, INICIO, FIM],
  );
  // Serviço com aprovação da equipe, grade de terça às 14:00.
  await pool.query(
    "insert into public.calendar_event_types(id,organization_id,name,slug,duration_minutes,minimum_notice_minutes,service_enabled,booking_mode,requires_confirmation) values($1,$2,'Aula fictícia','aula-fb71',40,0,true,'collective_unlimited',true) on conflict (id) do nothing",
    [TIPO_SERVICO, ORG],
  );
  await pool.query(
    "insert into public.calendar_service_schedule(organization_id,event_type_id,weekday,timing_kind,start_minute) values($1,$2,2,'fixed',840)",
    [ORG, TIPO_SERVICO],
  );
});

afterAll(() => pool.end());

describe("confirmação de compromisso pela IA", () => {
  it("compromisso comum aguardando o cliente: a confirmação pelo servidor vale", async () => {
    const antes = await compromisso(COMPROMISSO_COMUM);
    expect(antes.status).toBe("pending");

    const r = await comoServidor((db) => confirmar(db, COMPROMISSO_COMUM, antes.revision));

    expect(r.status).toBe("confirmed");
    const depois = await compromisso(COMPROMISSO_COMUM);
    expect(depois.status).toBe("confirmed");
    // Não é aprovação de equipe: nenhuma pessoa fica registrada como quem aprovou.
    expect(depois.service_confirmed_by_user_id).toBeNull();
  });

  it("serviço com aprovação da equipe: o servidor não confirma, e a reserva continua aguardando", async () => {
    const { rows } = await pool.query<{ r: Linha }>("select public.fn_calendar_service_book($1,$2,$3) r", [
      ORG,
      { type: "user", id: GERENTE },
      {
        event_type_id: TIPO_SERVICO,
        starts_at: INICIO,
        contact_id: CONTATO_SERVICO,
        operation_key: "fb710000-5555-4000-8000-000000000001",
      },
    ]);
    const reserva = rows[0]!.r;
    expect(reserva.status).toBe("pending");

    await expect(comoServidor((db) => confirmar(db, String(reserva.id), reserva.revision))).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("service_human_confirmation_required"),
    });

    const depois = await compromisso(String(reserva.id));
    expect(depois.status).toBe("pending");
    expect(String(depois.revision)).toBe(String(reserva.revision));
    expect(depois.service_confirmed_by_user_id).toBeNull();

    // Controle: a recusa é da regra da equipe, e não da fixture. A pessoa da
    // equipe confirma a mesma reserva, na mesma revisão.
    const pelaEquipe = await comoGerente((db) => confirmar(db, String(reserva.id), reserva.revision));
    expect(pelaEquipe.status).toBe("confirmed");
    expect(pelaEquipe.service_confirmed_by_user_id).toBe(GERENTE);
  });
});
