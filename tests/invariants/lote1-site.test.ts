import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { columnExists, sql } from "./gov-helpers";

/**
 * CHAT DO SITE: VISITANTE SEM PROVA DE POSSE (migration 9949), no banco.
 *
 * O código (`lib/channels/site/visitante.ts` e `parada.ts`) lê duas colunas novas
 * de `site_chat_visitors`: `ficha_existente` (o visitante chegou a uma ficha que já
 * existia) e `parado_em` (o chat do site daquele contato parou a pedido dele). Aqui
 * se prova o que o banco entrega: as colunas no baseline aplicado, o padrão da
 * linha nova, o preenchimento das linhas que já existiam quando a coluna nasce, e
 * o bloco reaplicado sem mudar nada. A decisão do código está em
 * `lib/channels/site/visitante.test.ts`.
 */

const id = (n: number) => `f6000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = id(1);
const SESSAO = id(2);
const FICHA_ANTIGA = id(3);
const FICHA_DO_VISITANTE = id(4);
const CONVERSA_ANTIGA = id(5);
const CONVERSA_NOVA = id(6);
const VISITANTE_DA_ANTIGA = id(7);
const VISITANTE_DA_NOVA = id(8);

const RAIZ = join(__dirname, "..", "..");
const ABRE = "-- ---- chat do site: visitante sem prova de posse (migration 9949) ----";
const FECHA = "-- ---- fim: chat do site: visitante sem prova de posse (migration 9949) ----";

function bloco(texto: string): string {
  const i = texto.lastIndexOf(ABRE);
  const f = texto.indexOf(FECHA, i);
  if (i < 0 || f < 0) throw new Error("bloco da migration 9949 não encontrado");
  return texto.slice(i, f + FECHA.length);
}

const BASELINE = readFileSync(join(RAIZ, "supabase/baseline.sql"), "utf8");
const MIGRATION = readFileSync(
  join(RAIZ, "supabase/migrations/20261109170000_9949_chat_do_site_visitante_sem_prova.sql"),
  "utf8",
);

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'lote1-site', 'Lote 1 Site', 'Lote 1 Site') on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${SESSAO}', '${ORG}', 'lote1-site-${SESSAO}', '\\x00'::bytea) on conflict do nothing;
    insert into public.contacts (id, organization_id, name, display_name, created_at)
      values ('${FICHA_ANTIGA}', '${ORG}', 'Ficha Antiga', 'Ficha Antiga', now() - interval '30 days'),
             ('${FICHA_DO_VISITANTE}', '${ORG}', 'Ficha Nova', 'Ficha Nova', now() - interval '2 days')
      on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${CONVERSA_ANTIGA}', '${ORG}', '${FICHA_ANTIGA}', '${SESSAO}', 'open'),
             ('${CONVERSA_NOVA}', '${ORG}', '${FICHA_DO_VISITANTE}', '${SESSAO}', 'open')
      on conflict do nothing;
    -- O segredo da ficha antiga nasceu muito depois dela; o da ficha nova, no mesmo instante.
    insert into public.site_chat_visitors (id, organization_id, channel_session_id, contact_id, conversation_id, token_hash, created_at)
      values ('${VISITANTE_DA_ANTIGA}', '${ORG}', '${SESSAO}', '${FICHA_ANTIGA}', '${CONVERSA_ANTIGA}', 'lote1-site-a', now() - interval '1 day'),
             ('${VISITANTE_DA_NOVA}', '${ORG}', '${SESSAO}', '${FICHA_DO_VISITANTE}', '${CONVERSA_NOVA}', 'lote1-site-b', now() - interval '2 days')
      on conflict do nothing;
  `);
});

describe("as colunas da 9949 no baseline aplicado", () => {
  it("existem, e a linha nova nasce sem a marca e sem parada", () => {
    expect(columnExists("site_chat_visitors", "ficha_existente")).toBe(true);
    expect(columnExists("site_chat_visitors", "parado_em")).toBe(true);
    // As linhas acima nasceram depois do baseline: valem os padrões.
    const r = sql(`select ficha_existente::text || '|' || coalesce(parado_em::text, 'null')
                     from public.site_chat_visitors where id = '${VISITANTE_DA_ANTIGA}';`);
    expect(r).toBe("false|null");
  });

  it("o bloco do baseline é o da migration, sem diferença", () => {
    expect(bloco(BASELINE)).toBe(bloco(MIGRATION));
  });
});

describe("o preenchimento das linhas que já existiam", () => {
  it("marca só o visitante que chegou a uma ficha mais velha que o segredo, e reaplicar não muda nada", () => {
    // Numa transação desfeita no fim: a coluna some, o bloco a recria como o
    // update.sh de quem já tinha linhas, e o banco volta como estava.
    const out = sql(`
      begin;
      alter table public.site_chat_visitors drop column ficha_existente, drop column parado_em;
      ${bloco(BASELINE)}
      select string_agg(id::text || '=' || ficha_existente::text, ',' order by id)
        from public.site_chat_visitors where id in ('${VISITANTE_DA_ANTIGA}', '${VISITANTE_DA_NOVA}');
      ${bloco(BASELINE)}
      select string_agg(id::text || '=' || ficha_existente::text, ',' order by id)
        from public.site_chat_visitors where id in ('${VISITANTE_DA_ANTIGA}', '${VISITANTE_DA_NOVA}');
      rollback;
    `);
    const linhas = out.split("\n").filter((l) => l.includes("="));
    const esperado = `${VISITANTE_DA_ANTIGA}=true,${VISITANTE_DA_NOVA}=false`;
    expect(linhas).toEqual([esperado, esperado]);
  });
});
