/**
 * O arquivo de webhooks deixa de guardar a assinatura da Nuvemshop (migration 9948).
 *
 * As rotas já não gravam o cabeçalho; o bloco do baseline limpa o que ficou de
 * antes, em qualquer banco que atualize. O bloco é EXTRAÍDO do
 * `supabase/baseline.sql` e executado como texto, para o teste medir o que o
 * cliente recebe e não uma cópia.
 *
 * Mede:
 *   - a linha da Nuvemshop perde a assinatura (coluna e cabeçalho) e mantém o
 *     resto: corpo, outros cabeçalhos, `valid_signature`;
 *   - a linha de outro provedor não é tocada;
 *   - reaplicar o bloco não muda nada (idempotente).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./psql-transporte";

const BASELINE = join(process.cwd(), "supabase", "baseline.sql");
const MARCA = "-- ---- arquivo da Nuvemshop sem assinatura (migration 9948) ----";

function blocoDoBaseline(marca: string): string | null {
  const texto = readFileSync(BASELINE, "utf8");
  const inicio = texto.lastIndexOf(marca);
  if (inicio === -1) return null;
  const resto = texto.slice(inicio + marca.length);
  const fim = resto.indexOf("\n-- ---- ");
  return resto.slice(0, fim === -1 ? undefined : fim);
}

const BLOCO = blocoDoBaseline(MARCA);

const ORG = "f5000000-0000-4000-8000-0000000000f0";
const NUVEM = "f5000000-0000-4000-8000-0000000000f1";
const NUVEM_SO_NO_CABECALHO = "f5000000-0000-4000-8000-0000000000f2";
const WAHA = "f5000000-0000-4000-8000-0000000000f3";

interface Retrato {
  signature_header: string | null;
  headers: Record<string, string> | null;
  raw_body: string | null;
  valid_signature: boolean | null;
}

const retrato = (id: string): Retrato =>
  JSON.parse(
    sql(`select json_build_object('signature_header', signature_header, 'headers', headers,
                 'raw_body', raw_body, 'valid_signature', valid_signature)
           from public.webhook_events_log where id = '${id}'`).trim(),
  ) as Retrato;

beforeAll(() => {
  expect(BLOCO, "não achei o bloco da 9948 no baseline.sql: o teste perdeu o alvo").not.toBeNull();
  sql(`
    delete from public.webhook_events_log where organization_id = '${ORG}';
    insert into public.organizations (id, slug, legal_name, display_name)
    values ('${ORG}', 'lote1-webhooks-f5', 'Empresa Ficticia F5', 'Empresa Ficticia F5')
    on conflict (id) do nothing;

    insert into public.webhook_events_log
      (id, organization_id, provider, event_type, external_id, raw_body, headers,
       signature_header, valid_signature, status)
    values
      ('${NUVEM}', '${ORG}', 'nuvemshop', 'order/created', 'order/created:1:2', '{"store_id":1,"id":2}',
       '{"user-agent":"Nuvemshop","x-linkedstore-hmac-sha256":"aa11"}'::jsonb, 'aa11', true, 'received'),
      ('${NUVEM_SO_NO_CABECALHO}', '${ORG}', 'nuvemshop', 'store/redact', 'f5-store', '{"store_id":1}',
       '{"X-Linkedstore-Hmac-Sha256":"bb22","content-type":"application/json"}'::jsonb, null, true, 'received'),
      ('${WAHA}', '${ORG}', 'waha', 'message', 'f5-waha', '{"event":"message"}',
       '{"x-webhook-hmac":"cc33"}'::jsonb, 'cc33', true, 'received');
  `);
  sql(BLOCO ?? "");
});

describe("arquivo da Nuvemshop sem assinatura (9948)", () => {
  it("a linha da Nuvemshop perde a assinatura e guarda o resto", () => {
    const r = retrato(NUVEM);
    expect(r.signature_header).toBeNull();
    expect(r.headers).toEqual({ "user-agent": "Nuvemshop" });
    expect(r.raw_body).toBe('{"store_id":1,"id":2}');
    expect(r.valid_signature).toBe(true);
  });

  it("a assinatura que só estava no cabeçalho, com outra caixa, também sai", () => {
    expect(retrato(NUVEM_SO_NO_CABECALHO).headers).toEqual({ "content-type": "application/json" });
  });

  it("a linha de outro provedor não é tocada", () => {
    const r = retrato(WAHA);
    expect(r.signature_header).toBe("cc33");
    expect(r.headers).toEqual({ "x-webhook-hmac": "cc33" });
  });

  it("reaplicar o bloco não muda nada", () => {
    const antes = [NUVEM, NUVEM_SO_NO_CABECALHO, WAHA].map(retrato);
    sql(BLOCO ?? "");
    expect([NUVEM, NUVEM_SO_NO_CABECALHO, WAHA].map(retrato)).toEqual(antes);
  });
});
