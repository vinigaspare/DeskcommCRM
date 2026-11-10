import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Webhooks da Nuvemshop: a assinatura não sai no arquivo, e a rota de apagar a
 * loja só aceita corpo de pedido de apagar a loja.
 *
 * A assinatura (`x-linkedstore-hmac-sha256`) cobre só os bytes do corpo, sem
 * carimbo de tempo nem tipo de evento, e a chave é o segredo do app. Por isso:
 *   - corpo e assinatura não ficam guardados juntos no `webhook_events_log`
 *     (nem na coluna `signature_header`, nem dentro de `headers`);
 *   - um corpo assinado de outro evento (pedido, cliente) não abre o pedido de
 *     anonimizar a empresa inteira.
 *
 * Controle: o pedido de apagar a loja, como a Nuvemshop o manda, segue criando o
 * pedido LGPD e emitindo o evento.
 */

const ORG = "f5000000-0000-4000-8000-000000000002";
const SEGREDO = "segredo-do-app-ficticio-f5";
const LOJA = 7777;

const inserts: Array<{ tabela: string; valores: Record<string, unknown> }> = [];
const rpcs: Array<{ nome: string; args: Record<string, unknown> }> = [];
const pedidosLgpd: Array<Record<string, unknown>> = [];

function consulta(tabela: string) {
  const q: Record<string, unknown> = {};
  const resultado = () => {
    if (tabela === "tenant_integrations") {
      return {
        data: { id: "f5000000-0000-4000-8000-0000000000c1", organization_id: ORG, webhook_secret_encrypted: "\\x00" },
        error: null,
      };
    }
    if (tabela === "contacts") return { data: null, error: null, count: 3 };
    return { data: null, error: null };
  };
  for (const f of ["eq", "neq", "is", "in", "select"]) q[f] = () => q;
  q.maybeSingle = async () => resultado();
  // A busca da loja lê até duas linhas (lib/nuvemshop/loja.ts).
  q.limit = async () => {
    const r = resultado();
    return tabela === "tenant_integrations" ? { data: [r.data], error: null } : r;
  };
  q.single = async () => resultado();
  q.then = (ok: (r: unknown) => unknown) => Promise.resolve(resultado()).then(ok);
  return q;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => ({
      select: () => consulta(tabela),
      insert: (valores: Record<string, unknown>) => {
        inserts.push({ tabela, valores });
        const r = { data: { id: "f5000000-0000-4000-8000-0000000000d1" }, error: null };
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.single = async () => r;
        q.maybeSingle = async () => r;
        q.then = (ok: (x: unknown) => unknown) => Promise.resolve(r).then(ok);
        return q;
      },
    }),
    rpc: async (nome: string, args: Record<string, unknown>) => {
      rpcs.push({ nome, args });
      if (nome === "fn_decrypt_oauth") return { data: SEGREDO, error: null };
      return { data: null, error: null };
    },
  }),
}));

vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/lgpd/repository", () => ({
  createLgpdRequest: async (input: Record<string, unknown>) => {
    pedidosLgpd.push(input);
    return { id: "f5000000-0000-4000-8000-0000000000e1", due_at: "2026-11-30T00:00:00.000Z" };
  },
  findContactByExternalId: async () => null,
}));

import { POST as apagarLoja } from "@/app/api/v1/webhooks/nuvemshop/store-redact/route";
import { POST as eventoDaLoja } from "@/app/api/v1/webhooks/nuvemshop/[event]/route";

function assinado(corpo: Record<string, unknown>) {
  const raw = JSON.stringify(corpo);
  const assinatura = createHmac("sha256", SEGREDO).update(raw, "utf8").digest("hex");
  return {
    text: async () => raw,
    headers: new Headers({
      "content-type": "application/json",
      "x-linkedstore-hmac-sha256": assinatura,
      "user-agent": "Nuvemshop-Webhook",
    }),
  } as never;
}

const arquivados = () => inserts.filter((i) => i.tabela === "webhook_events_log").map((i) => i.valores);
const emitidos = () => rpcs.filter((r) => r.nome === "emit_event");

beforeEach(() => {
  inserts.length = 0;
  rpcs.length = 0;
  pedidosLgpd.length = 0;
});

describe("apagar a loja: o corpo assinado tem de ser o pedido de apagar a loja", () => {
  it("corpo assinado de um evento de pedido é recusado sem criar pedido LGPD", async () => {
    const res = await apagarLoja(assinado({ store_id: LOJA, event: "order/created", id: 12345 }));
    expect(res.status).toBe(400);
    expect(pedidosLgpd).toEqual([]);
    expect(emitidos()).toEqual([]);
  });

  it("corpo assinado de um pedido de apagar cliente é recusado", async () => {
    const res = await apagarLoja(
      assinado({ store_id: LOJA, customer: { id: 1, email: "titular@exemplo.test" }, orders_to_redact: [10] }),
    );
    expect(res.status).toBe(400);
    expect(pedidosLgpd).toEqual([]);
    expect(emitidos()).toEqual([]);
  });

  it("controle: o pedido de apagar a loja segue abrindo o pedido LGPD", async () => {
    const res = await apagarLoja(assinado({ store_id: LOJA }));
    expect(res.status).toBe(200);
    expect(pedidosLgpd).toHaveLength(1);
    expect(pedidosLgpd[0]).toMatchObject({ requestType: "store_redact", scope: "tenant" });
    expect(emitidos().map((e) => e.args.p_event_type)).toEqual(["lgpd.redact_received"]);
  });

  it("controle: o corpo que declara o evento store/redact também entra", async () => {
    const res = await apagarLoja(assinado({ store_id: String(LOJA), event: "store/redact" }));
    expect(res.status).toBe(200);
    expect(pedidosLgpd).toHaveLength(1);
  });
});

describe("o arquivo de webhooks da Nuvemshop não guarda a assinatura", () => {
  const semAssinatura = (linha: Record<string, unknown> | undefined) => {
    expect(linha).toBeDefined();
    expect(linha?.signature_header).toBeNull();
    const cabecalhos = Object.keys((linha?.headers ?? {}) as Record<string, string>).map((k) => k.toLowerCase());
    expect(cabecalhos).not.toContain("x-linkedstore-hmac-sha256");
    expect(cabecalhos).toContain("user-agent");
    expect(linha?.valid_signature).toBe(true);
  };

  it("na rota de apagar a loja", async () => {
    await apagarLoja(assinado({ store_id: LOJA }));
    semAssinatura(arquivados()[0]);
  });

  it("na rota dos eventos da loja", async () => {
    const res = await eventoDaLoja(assinado({ store_id: LOJA, event: "order/created", id: 12345 }), {
      params: Promise.resolve({ event: "order-created" }),
    });
    expect(res.status).toBe(200);
    semAssinatura(arquivados()[0]);
  });
});
