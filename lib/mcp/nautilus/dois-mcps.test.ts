/**
 * NAUTILUS 6.7: as separações dos dois MCPs, medidas sem banco.
 *
 * - Cada tipo de token alcança só a sua lista, e nenhuma ferramenta nova entra
 *   no catálogo do agente de IA.
 * - O token de uso tira o papel do VÍNCULO de agora, não do token; quem saiu
 *   da empresa é recusado.
 * - O de implantação só vale enquanto quem o criou for admin.
 * - A API REST (o padrão de `validateBearerToken`) recusa os dois.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/auth/rate-limit", () => ({
  registrarFalhaDeToken: vi.fn(async () => undefined),
  tokenFailureLimited: vi.fn(async () => false),
}));

import { createAdminClient } from "@/lib/supabase/admin";

import { McpAuthError, validateBearerToken } from "../auth";
import { allTools } from "../tools";
import { ferramentasDoToken } from "./listas";

const ORG = "bbbbbbbb-2222-4222-8222-222222222222";
const TOKEN = "aaaaaaaa-1111-4111-8111-111111111111";
const PESSOA = "dddddddd-4444-4444-8444-444444444444";
const ADMIN = "cccccccc-3333-4333-8333-333333333333";

function banco(token: Record<string, unknown>, vinculos: Record<string, Record<string, unknown> | null>) {
  return {
    from: (tabela: string) => {
      const filtros: Record<string, unknown> = {};
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.eq = (col: string, v: unknown) => {
        filtros[col] = v;
        return c;
      };
      c.update = () => c;
      c.then = (r: (v: unknown) => unknown) => r({ error: null });
      c.maybeSingle = async () => {
        if (tabela === "api_tokens") return { data: token, error: null };
        if (tabela === "user_organizations") return { data: vinculos[String(filtros.user_id)] ?? null, error: null };
        throw new Error(`tabela inesperada: ${tabela}`);
      };
      return c;
    },
  };
}

function token(patch: Record<string, unknown>) {
  return {
    id: TOKEN,
    organization_id: ORG,
    scopes: ["mcp:read", "mcp:write", "role:admin"],
    revoked_at: null,
    expires_at: null,
    created_by: ADMIN,
    tipo: "integracao",
    user_id: null,
    organizations: { status: "active" },
    ...patch,
  };
}

const vivo = (role: string) => ({ role, revoked_at: null, accepted_at: "2026-01-01T00:00:00Z", invited_at: null });
const MCP = { tiposAceitos: ["integracao", "uso", "implantacao"] as const };
const BEARER = "Bearer dsk_abcd_segredo";

beforeEach(() => vi.mocked(createAdminClient).mockReset());

describe("cada token alcança só a sua lista", () => {
  const nomes = (tipo: "integracao" | "uso" | "implantacao") => ferramentasDoToken(tipo).map((t) => t.name);

  it("integração continua com o catálogo inteiro de sempre", () => {
    expect(ferramentasDoToken("integracao")).toBe(allTools);
  });

  it("nenhuma ferramenta dos dois MCPs entra no catálogo do agente de IA", () => {
    const doAgente = new Set(allTools.map((t) => t.name));
    for (const n of ["crm_relatorio_da_equipe", "crm_criar_tarefa", "crm_listar_tarefas", "crm_criar_funil", "crm_criar_agente", "crm_convidar_pessoa", "crm_importar_contatos", "crm_configuracao_guiada", "crm_criar_automacao_de_modelo"]) {
      expect(doAgente.has(n), n).toBe(false);
    }
  });

  it("o de uso não monta a empresa e não manda mensagem", () => {
    const uso = nomes("uso");
    expect(uso).toEqual(expect.arrayContaining(["crm_relatorio_da_equipe", "crm_criar_tarefa", "crm_move_lead_stage", "crm_set_automation_rule_active"]));
    for (const n of ["crm_criar_funil", "crm_criar_agente", "crm_convidar_pessoa", "crm_importar_contatos", "crm_configuracao_guiada"]) {
      expect(uso, n).not.toContain(n);
    }
    expect(uso.filter((n) => /send|start_conversation|whatsapp|followup/.test(n))).toEqual([]);
  });

  it("o de implantação não mexe no dia a dia e não liga nada", () => {
    const impl = nomes("implantacao");
    expect(impl).toEqual(expect.arrayContaining(["crm_configuracao_guiada", "crm_criar_funil", "crm_criar_agente", "crm_importar_contatos"]));
    for (const n of ["crm_move_lead_stage", "crm_set_automation_rule_active", "crm_criar_tarefa", "crm_relatorio_da_equipe", "crm_list_leads"]) {
      expect(impl, n).not.toContain(n);
    }
    expect(impl.filter((n) => /send|start_conversation|whatsapp|followup|appointment/.test(n))).toEqual([]);
  });

  it("nome repetido dentro de uma lista quebraria o registro do servidor", () => {
    for (const tipo of ["uso", "implantacao"] as const) {
      const n = nomes(tipo);
      expect(new Set(n).size, tipo).toBe(n.length);
    }
  });
});

describe("o token de uso é da pessoa, com o papel de agora", () => {
  it("o papel vem do vínculo, não do `role:` gravado no token", async () => {
    vi.mocked(createAdminClient).mockReturnValue(
      banco(token({ tipo: "uso", user_id: PESSOA, created_by: PESSOA }), { [PESSOA]: vivo("agent") }) as never,
    );
    const r = await validateBearerToken(BEARER, MCP);
    expect(r).toMatchObject({ tipo: "uso", role: "agent", userId: PESSOA, actor: { type: "user", id: PESSOA, role: "agent" } });
  });

  it("quem saiu da empresa é recusado", async () => {
    vi.mocked(createAdminClient).mockReturnValue(
      banco(token({ tipo: "uso", user_id: PESSOA, created_by: PESSOA }), { [PESSOA]: { ...vivo("manager"), revoked_at: "2026-11-01T00:00:00Z" } }) as never,
    );
    await expect(validateBearerToken(BEARER, MCP)).rejects.toMatchObject({ httpStatus: 401 });
  });

  it("token de uso cujo dono não é quem o emitiu é recusado, mesmo com o dono vivo na empresa", async () => {
    // A rota de emissão grava sempre `user_id = created_by`. Uma linha em que os
    // dois divergem não saiu dela: agir nela seria agir em nome de quem não pediu.
    vi.mocked(createAdminClient).mockReturnValue(
      banco(token({ tipo: "uso", user_id: PESSOA, created_by: ADMIN }), { [PESSOA]: vivo("agent"), [ADMIN]: vivo("admin") }) as never,
    );
    await expect(validateBearerToken(BEARER, MCP)).rejects.toMatchObject({ httpStatus: 401 });
  });

  it("convite não aceito não vale como vínculo", async () => {
    vi.mocked(createAdminClient).mockReturnValue(
      banco(token({ tipo: "uso", user_id: PESSOA, created_by: PESSOA }), { [PESSOA]: { ...vivo("agent"), accepted_at: null, invited_at: "2026-11-01T00:00:00Z" } }) as never,
    );
    await expect(validateBearerToken(BEARER, MCP)).rejects.toBeInstanceOf(McpAuthError);
  });
});

describe("o token de implantação", () => {
  it("vale como admin enquanto quem o criou for admin, e o ator é o token, não a pessoa", async () => {
    vi.mocked(createAdminClient).mockReturnValue(banco(token({ tipo: "implantacao" }), { [ADMIN]: vivo("admin") }) as never);
    const r = await validateBearerToken(BEARER, MCP);
    expect(r).toMatchObject({ tipo: "implantacao", role: "admin", actor: { type: "api_token", id: TOKEN } });
    expect(r.userId).toBeUndefined();
  });

  it("quem criou deixou de ser admin: recusado", async () => {
    vi.mocked(createAdminClient).mockReturnValue(banco(token({ tipo: "implantacao" }), { [ADMIN]: vivo("manager") }) as never);
    await expect(validateBearerToken(BEARER, MCP)).rejects.toMatchObject({ httpStatus: 403 });
  });
});

describe("a API REST só aceita o token de integração", () => {
  it.each(["uso", "implantacao"])("token de %s é recusado sem os tipos do MCP", async (tipo) => {
    vi.mocked(createAdminClient).mockReturnValue(
      banco(token({ tipo, user_id: PESSOA }), { [PESSOA]: vivo("admin"), [ADMIN]: vivo("admin") }) as never,
    );
    await expect(validateBearerToken(BEARER)).rejects.toMatchObject({ httpStatus: 401 });
  });

  it("e o de integração segue com o papel do token", async () => {
    vi.mocked(createAdminClient).mockReturnValue(banco(token({}), {}) as never);
    await expect(validateBearerToken(BEARER)).resolves.toMatchObject({ role: "admin", actor: { type: "api_token" } });
  });
});
