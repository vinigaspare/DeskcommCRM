import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { countAs, sql, writeCountAs } from "./gov-helpers";

/**
 * PROPOSTA SÓ DO SERVIDOR E CANAL DA VOZ (migration 9961), no banco.
 *
 * 1. `flywheel_distiller_proposals`: a sessão lê as propostas da própria
 *    empresa e não escreve nenhuma (nem viewer, nem admin). Quem grava é o
 *    servidor, pela chave de serviço.
 * 2. `voice_calls.asterisk_channel_id`: só UUID (ou nulo). O que já estava fora
 *    do formato é saneado ao aplicar o bloco: a ligação na fila é encerrada
 *    como falha e o valor é apagado.
 */

const id = (n: number) => `fa430000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const EMPRESA_A = id(1);
const EMPRESA_B = id(2);
const ADMIN_A = id(10);
const VIEWER_A = id(11);
const MANAGER_A = id(12);
const MEMBRO_B = id(13);
const PROPOSTA_A = id(20);
const PROPOSTA_B = id(21);
const LIGACAO_FILA = id(30);
const LIGACAO_ANTIGA = id(31);
const LIGACAO_BOA = id(32);
const UUID_BOM = "fa430000-aaaa-4bbb-8ccc-000000000040";

const RAIZ = join(__dirname, "..", "..");
const ABRE = "-- ---- proposta só do servidor e canal da voz (migration 9961) ----";
const FECHA = "-- ---- fim: proposta só do servidor e canal da voz (migration 9961) ----";

function bloco(texto: string): string {
  const i = texto.lastIndexOf(ABRE);
  const f = texto.indexOf(FECHA, i);
  if (i < 0 || f < 0) throw new Error("bloco da migration 9961 não encontrado");
  return texto.slice(i, f + FECHA.length);
}

const BASELINE = readFileSync(join(RAIZ, "supabase/baseline.sql"), "utf8");
const MIGRATION = readFileSync(
  join(RAIZ, "supabase/migrations/20261111130000_9961_proposta_so_do_servidor_e_canal_da_voz.sql"),
  "utf8",
);

function erroDe(fn: () => unknown): string {
  try {
    fn();
    return "";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${ADMIN_A}', 'lote4-portoes-admin@invariant.test'),
      ('${VIEWER_A}', 'lote4-portoes-viewer@invariant.test'),
      ('${MANAGER_A}', 'lote4-portoes-manager@invariant.test'),
      ('${MEMBRO_B}', 'lote4-portoes-b@invariant.test')
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, status) values
      ('${EMPRESA_A}', 'lote4-portoes-a', 'Lote 4 Portoes A', 'Lote 4 Portoes A', 'active'),
      ('${EMPRESA_B}', 'lote4-portoes-b', 'Lote 4 Portoes B', 'Lote 4 Portoes B', 'active')
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN_A}', '${EMPRESA_A}', 'admin', now()),
      ('${VIEWER_A}', '${EMPRESA_A}', 'viewer', now()),
      ('${MANAGER_A}', '${EMPRESA_A}', 'manager', now()),
      ('${MEMBRO_B}', '${EMPRESA_B}', 'admin', now())
      on conflict do nothing;
    insert into public.flywheel_distiller_proposals
      (id, organization_id, run_id, dataset, type, target, content, evidence) values
      ('${PROPOSTA_A}', '${EMPRESA_A}', gen_random_uuid(), 'lote4', 'playbook_bullet', 'playbook',
       'sempre confirme o CEP', '{}'::jsonb),
      ('${PROPOSTA_B}', '${EMPRESA_B}', gen_random_uuid(), 'lote4', 'playbook_bullet', 'playbook',
       'texto da outra empresa', '{}'::jsonb)
      on conflict do nothing;
  `);
});

afterAll(() => {
  sql(`
    delete from public.voice_calls where organization_id = '${EMPRESA_A}';
    delete from public.flywheel_distiller_proposals where organization_id in ('${EMPRESA_A}', '${EMPRESA_B}');
  `);
});

describe("o bloco da 9961 no baseline", () => {
  it("é o mesmo da migration", () => {
    expect(bloco(BASELINE)).toBe(bloco(MIGRATION));
  });
});

describe("propostas do flywheel: a sessão só lê", () => {
  const conteudo = () =>
    sql(`select content from public.flywheel_distiller_proposals where id = '${PROPOSTA_A}';`);

  it("viewer e admin não trocam o texto da proposta pela sessão", () => {
    for (const quem of [VIEWER_A, ADMIN_A]) {
      expect(
        erroDe(() =>
          writeCountAs(
            quem,
            `update public.flywheel_distiller_proposals set content = 'outro texto' where id = '${PROPOSTA_A}'`,
          ),
        ),
      ).toContain("permission denied");
    }
    expect(conteudo()).toBe("sempre confirme o CEP");
  });

  it("nem cria nem apaga proposta pela sessão", () => {
    expect(
      erroDe(() =>
        writeCountAs(
          ADMIN_A,
          `insert into public.flywheel_distiller_proposals (organization_id, run_id, dataset, type, target, content, evidence)
           values ('${EMPRESA_A}', gen_random_uuid(), 'lote4', 'playbook_bullet', 'playbook', 'nova', '{}'::jsonb)`,
        ),
      ),
    ).toContain("permission denied");
    expect(
      erroDe(() =>
        writeCountAs(ADMIN_A, `delete from public.flywheel_distiller_proposals where id = '${PROPOSTA_A}'`),
      ),
    ).toContain("permission denied");
    expect(sql(`select count(*) from public.flywheel_distiller_proposals where organization_id = '${EMPRESA_A}';`)).toBe(
      "1",
    );
  });

  it("CONTROLE: membro lê as propostas da própria empresa, e zero da outra", () => {
    const daA = `select count(*) from public.flywheel_distiller_proposals where id = '${PROPOSTA_A}';`;
    const daB = `select count(*) from public.flywheel_distiller_proposals where id = '${PROPOSTA_B}';`;
    expect(countAs(VIEWER_A, daA)).toBe(1);
    expect(countAs(VIEWER_A, daB)).toBe(0);
    expect(countAs(MEMBRO_B, daA)).toBe(0);
  });

  it("CONTROLE: o servidor segue gravando", () => {
    sql(`update public.flywheel_distiller_proposals set applied_at = now() where id = '${PROPOSTA_B}';`);
    expect(sql(`select applied_at is not null from public.flywheel_distiller_proposals where id = '${PROPOSTA_B}';`)).toBe(
      "t",
    );
  });

  it("a policy genérica por organização não existe mais: a única permissiva é a leitura", () => {
    expect(
      sql(`select string_agg(policyname || ':' || cmd, ',' order by policyname) from pg_policies
            where schemaname = 'public' and tablename = 'flywheel_distiller_proposals'
              and permissive = 'PERMISSIVE';`),
    ).toBe("flywheel_distiller_proposals_select_membro:SELECT");
  });

  it("sem escrita pela sessão, a tabela não leva as travas de escrita do suporte", () => {
    expect(
      sql(`select count(*) from pg_policies where schemaname = 'public'
            and tablename = 'flywheel_distiller_proposals' and policyname like 'support_write%';`),
    ).toBe("0");
  });
});

describe("voice_calls.asterisk_channel_id é UUID", () => {
  const ligacao = (canal: string) =>
    `insert into public.voice_calls (organization_id, direction, peer_phone, status, provider, handled_by, asterisk_channel_id)
     values ('${EMPRESA_A}', 'outbound', '+5531999990000', 'starting', 'sip', 'ai', '${canal}')`;

  it("o gerente, pela sessão, não grava canal fora do formato", () => {
    for (const ruim of ["abc,voice-agent:9092", "1789081888.0", UUID_BOM.toUpperCase()]) {
      expect(erroDe(() => writeCountAs(MANAGER_A, ligacao(ruim)))).toContain(
        "voice_calls_asterisk_channel_id_formato",
      );
    }
  });

  it("CONTROLE: o gerente grava canal em UUID", () => {
    expect(writeCountAs(MANAGER_A, ligacao(UUID_BOM))).toBe(1);
  });

  it("nem troca o canal de uma linha que existe por outro formato", () => {
    expect(
      erroDe(() =>
        writeCountAs(
          MANAGER_A,
          `update public.voice_calls set asterisk_channel_id = 'x,y' where asterisk_channel_id = '${UUID_BOM}'`,
        ),
      ),
    ).toContain("voice_calls_asterisk_channel_id_formato");
  });

  it("aplicar o bloco saneia o que já estava fora do formato e volta a validar (idempotente)", () => {
    sql(`
      alter table public.voice_calls drop constraint voice_calls_asterisk_channel_id_formato;
      insert into public.voice_calls (id, organization_id, direction, peer_phone, status, provider, handled_by, asterisk_channel_id, ended_at)
        values
        ('${LIGACAO_FILA}', '${EMPRESA_A}', 'outbound', '+5531999990001', 'starting', 'sip', 'ai', 'fila,ruim', null),
        ('${LIGACAO_ANTIGA}', '${EMPRESA_A}', 'inbound', '+5531999990002', 'ended', 'sip', 'ai', '1789081888.0', now()),
        ('${LIGACAO_BOA}', '${EMPRESA_A}', 'outbound', '+5531999990003', 'starting', 'sip', 'ai', '${id(41).replace("fa430000-0000", "fa430000-bbbb")}', null);
    `);
    sql(bloco(BASELINE));
    sql(bloco(BASELINE));

    expect(
      sql(`select status || '|' || coalesce(end_reason, '-') || '|' || coalesce(asterisk_channel_id, 'nulo') || '|' || (ended_at is not null)
             from public.voice_calls where id = '${LIGACAO_FILA}';`),
    ).toBe("ended|failed|nulo|true");
    expect(sql(`select coalesce(asterisk_channel_id, 'nulo') from public.voice_calls where id = '${LIGACAO_ANTIGA}';`)).toBe(
      "nulo",
    );
    expect(sql(`select status || '|' || asterisk_channel_id from public.voice_calls where id = '${LIGACAO_BOA}';`)).toBe(
      `starting|${id(41).replace("fa430000-0000", "fa430000-bbbb")}`,
    );
    expect(
      sql(`select convalidated from pg_constraint
            where conname = 'voice_calls_asterisk_channel_id_formato' and conrelid = 'public.voice_calls'::regclass;`),
    ).toBe("t");
  });
});
