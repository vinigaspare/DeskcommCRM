/**
 * A linha de auditoria tem teto nos campos que vêm do cabeçalho da requisição.
 *
 * `actor_user_agent` e `request_id` chegavam crus ao insert, e a linha fica
 * cinco anos sem poder ser apagada. O teto vale para `audit()` e para
 * `auditForOrganizations()`; um user-agent e um `X-Request-Id` comuns saem
 * byte a byte iguais.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ linhas: [] as Record<string, unknown>[] }));

vi.mock("@/lib/env", () => ({ env: { SUPABASE_SERVICE_ROLE_KEY: "sb_secret_sintetica_para_teste_0123456789" } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => { throw new Error("sem sessão no teste"); } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: async (linha: Record<string, unknown> | Record<string, unknown>[]) => {
        h.linhas.push(...(Array.isArray(linha) ? linha : [linha]));
        return { error: null };
      },
    }),
  }),
}));

import { audit, auditForOrganizations, LIMITE_DO_REQUEST_ID, LIMITE_DO_USER_AGENT } from "./index";

const UA_COMUM =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const REQ_COMUM = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";

beforeEach(() => {
  h.linhas = [];
});

describe("audit: teto dos campos do cabeçalho", () => {
  it("user-agent e request id comuns saem iguais", async () => {
    await audit({ action: "auth.login_failed", requestId: REQ_COMUM, userAgent: UA_COMUM, ip: "203.0.113.5" });
    expect(h.linhas).toHaveLength(1);
    expect(h.linhas[0]).toMatchObject({ request_id: REQ_COMUM, actor_user_agent: UA_COMUM, actor_ip: "203.0.113.5" });
  });

  it("campo ausente continua nulo", async () => {
    await audit({ action: "auth.login_failed" });
    expect(h.linhas[0]).toMatchObject({ request_id: null, actor_user_agent: null });
  });

  it("user-agent e request id longos são cortados no teto", async () => {
    await audit({ action: "auth.login_failed", requestId: "r".repeat(5000), userAgent: "u".repeat(100_000) });
    const linha = h.linhas[0]!;
    expect((linha.actor_user_agent as string).length).toBe(LIMITE_DO_USER_AGENT);
    expect((linha.request_id as string).length).toBe(LIMITE_DO_REQUEST_ID);
  });

  it("o insert em lote tem o mesmo teto", async () => {
    await auditForOrganizations(
      { action: "auth.login_failed", requestId: "r".repeat(5000), userAgent: "u".repeat(100_000) },
      ["fa500000-0000-4000-8000-000000000001", "fa500000-0000-4000-8000-000000000002"],
    );
    expect(h.linhas).toHaveLength(2);
    for (const linha of h.linhas) {
      expect((linha.actor_user_agent as string).length).toBe(LIMITE_DO_USER_AGENT);
      expect((linha.request_id as string).length).toBe(LIMITE_DO_REQUEST_ID);
    }
  });
});
