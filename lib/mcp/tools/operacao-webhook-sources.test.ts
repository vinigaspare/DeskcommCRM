import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `crm_list_webhook_sources` roda com a chave de serviço, que não passa pela RLS,
 * e a RLS de `webhook_sources` é de gerente para cima. O `path_token` abre a URL de
 * captação; abaixo de gerente (atendente e agente de IA) ele não sai pela
 * ferramenta. O resto da entrada continua saindo.
 */
const listar = vi.fn();
vi.mock("@/lib/operacao/entradas-automaticas", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  listarEntradasAutomaticas: (...a: unknown[]) => listar(...a),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { crmListWebhookSources } from "./operacao";
import type { McpContext } from "../types";
import type { Role } from "@/lib/auth/types";

const ENTRADA = {
  id: "f4000000-7777-4000-8000-000000000001",
  name: "Site",
  is_active: true,
  path_token: "tok-da-url-de-captacao",
  has_secret: true,
};

function ctx(role: Role): McpContext {
  return {
    organizationId: "f4000000-0000-4000-8000-000000000001",
    role,
    actor: { type: "api_token", id: "t", role } as McpContext["actor"],
    apiTokenId: "t",
    requestId: "r",
    supabase: {} as McpContext["supabase"],
  };
}

beforeEach(() => {
  listar.mockReset().mockResolvedValue([ENTRADA]);
});

describe("crm_list_webhook_sources e o path_token", () => {
  it.each<Role>(["agent", "ai_operator"])("%s recebe a entrada sem o path_token", async (role) => {
    const r = (await crmListWebhookSources.handler({ only_active: false }, ctx(role))) as {
      entradas: Array<Record<string, unknown>>;
    };
    expect(r.entradas).toHaveLength(1);
    expect(r.entradas[0]).not.toHaveProperty("path_token");
    expect(r.entradas[0]).toMatchObject({ id: ENTRADA.id, name: "Site", has_secret: true });
    expect(JSON.stringify(r)).not.toContain("tok-da-url-de-captacao");
  });

  it.each<Role>(["manager", "admin"])("%s recebe o path_token", async (role) => {
    const r = (await crmListWebhookSources.handler({ only_active: false }, ctx(role))) as {
      entradas: Array<Record<string, unknown>>;
    };
    expect(r.entradas[0]).toMatchObject({ path_token: "tok-da-url-de-captacao" });
  });
});
