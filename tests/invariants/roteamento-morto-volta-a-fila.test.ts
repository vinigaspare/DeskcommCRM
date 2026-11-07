/**
 * A CONVERSA QUE O DRENO GENÉRICO TIROU DA DISTRIBUIÇÃO VOLTA PARA A FILA.
 *
 * O bloco é extraído do arquivo que o `update.sh` reaplica e executado de verdade.
 * O índice único de pedido em aberto (`organization_id, entity_id`) reprova o
 * bloco inteiro se ele reviver duas linhas da mesma conversa, e por isso há um
 * caso para cada recorte.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { GOV_AGENT_A, GOV_ORG, GOV_SESSION, lastLine, seedGov, sql } from "./gov-helpers";

const MARCADOR = "-- ---- Roteamento morto pelo dreno genérico volta à fila";
const TIPO = "conversation.routing_requested";
const MOTIVO = "tentativa não voltou em 10 min (processo derrubado?)";

// Um contato por conversa: `uniq_conversations_1to1_per_contact_session`.
const contato = (n: number) => `99380000-0000-4000-8000-00000000000${n}`;
const SEM_DONO = "99380000-0000-4000-8000-0000000000a1";
const COM_PEDIDO_ABERTO = "99380000-0000-4000-8000-0000000000a2";
const COM_DONO = "99380000-0000-4000-8000-0000000000a3";
const OUTRO_MOTIVO = "99380000-0000-4000-8000-0000000000a4";

function bloco(): string {
  const baseline = readFileSync(join(process.cwd(), "supabase", "baseline.sql"), "utf8");
  const inicio = baseline.indexOf(MARCADOR);
  if (inicio < 0) throw new Error("bloco não encontrado no baseline");
  const fim = baseline.indexOf("\n-- ---- ", inicio + MARCADOR.length);
  return baseline.slice(inicio, fim);
}

function evento(conversa: string, status: string, erro: string | null, criadoHaMin: number): void {
  sql(`
    insert into public.event_log (organization_id, event_type, entity_kind, entity_id, status, attempts, last_error, created_at)
    values ('${GOV_ORG}', '${TIPO}', 'conversation', '${conversa}', '${status}', 6,
            ${erro ? `'${erro}'` : "null"}, now() - interval '${criadoHaMin} minutes');
  `);
}

function linhasDe(conversa: string): Array<{ status: string; attempts: number }> {
  return JSON.parse(
    lastLine(
      sql(`select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]') from (
             select status, attempts, created_at from public.event_log
              where entity_id = '${conversa}' and event_type = '${TIPO}') t;`),
    ),
  );
}

describe("roteamento morto volta à fila", () => {
  beforeAll(() => {
    seedGov();
    sql(`
      insert into public.contacts (id, organization_id, display_name)
      values ('${contato(1)}', '${GOV_ORG}', 'Roteamento morto 1'),
             ('${contato(2)}', '${GOV_ORG}', 'Roteamento morto 2'),
             ('${contato(3)}', '${GOV_ORG}', 'Roteamento morto 3'),
             ('${contato(4)}', '${GOV_ORG}', 'Roteamento morto 4');
      insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${SEM_DONO}', '${GOV_ORG}', '${contato(1)}', '${GOV_SESSION}', 'open'),
             ('${COM_PEDIDO_ABERTO}', '${GOV_ORG}', '${contato(2)}', '${GOV_SESSION}', 'pending'),
             ('${COM_DONO}', '${GOV_ORG}', '${contato(3)}', '${GOV_SESSION}', 'open'),
             ('${OUTRO_MOTIVO}', '${GOV_ORG}', '${contato(4)}', '${GOV_SESSION}', 'open');
      update public.conversations set assigned_to_user_id = '${GOV_AGENT_A}' where id = '${COM_DONO}';
      delete from public.event_log where event_type = '${TIPO}' and entity_id in
        ('${SEM_DONO}', '${COM_PEDIDO_ABERTO}', '${COM_DONO}', '${OUTRO_MOTIVO}');
    `);
    evento(SEM_DONO, "dead", MOTIVO, 60);
    evento(SEM_DONO, "dead", MOTIVO, 30);
    evento(COM_PEDIDO_ABERTO, "dead", MOTIVO, 60);
    evento(COM_PEDIDO_ABERTO, "pending", null, 30);
    evento(COM_DONO, "dead", MOTIVO, 60);
    evento(OUTRO_MOTIVO, "dead", "falha de outra natureza", 60);
    sql(bloco());
  });

  it("revive só a linha mais nova da conversa sem dono, com as tentativas zeradas", () => {
    expect(linhasDe(SEM_DONO)).toEqual([
      expect.objectContaining({ status: "dead" }),
      { status: "pending", attempts: 0, created_at: expect.any(String) },
    ]);
  });

  it("não colide com o pedido que já está aberto", () => {
    expect(linhasDe(COM_PEDIDO_ABERTO).map((l) => l.status)).toEqual(["dead", "pending"]);
  });

  it("deixa como está a conversa que já tem dono", () => {
    expect(linhasDe(COM_DONO).map((l) => l.status)).toEqual(["dead"]);
  });

  it("deixa como está o evento morto por outro motivo", () => {
    expect(linhasDe(OUTRO_MOTIVO).map((l) => l.status)).toEqual(["dead"]);
  });

  it("reaplicar não muda nada", () => {
    sql(bloco());
    expect(linhasDe(SEM_DONO).map((l) => l.status)).toEqual(["dead", "pending"]);
  });
});
