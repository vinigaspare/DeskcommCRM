/**
 * Passo 1.1 do pós-virada: empresa nova nasce na interface nova.
 *
 * Três caminhos criam organização no app (cadastro, provisionamento externo e
 * painel do dono) e um na instalação (`scripts/bootstrap-owner.ts`). O teste do
 * cadastro roda o `ensureTenantForUser` de verdade contra um banco falso e
 * confere que a linha gravada liga a chave; a cerca no fim pega um caminho novo
 * que insira em `organizations` sem passar por `comInterfaceNova`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { comInterfaceNova } from "./interface-nova";

const h = vi.hoisted(() => ({
  inseridas: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/auth/cache-curto", () => ({ invalidarUsuario: () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    // A empresa do cadastro nasce pela função da migration 9966, que grava
    // `p_settings` como o `settings` da organização.
    rpc: async (fn: string, args: { p_nome: string; p_settings: unknown }) => {
      if (fn !== "fn_provisionar_empresa_do_cadastro") throw new Error(`rpc inesperada: ${fn}`);
      h.inseridas.push({ tabela: "organizations", display_name: args.p_nome, settings: args.p_settings });
      return { data: { organization_id: "org-nova", slug: "clinica", provisioned: true }, error: null };
    },
    from: (tabela: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        limit: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
        insert: (linha: Record<string, unknown>) => {
          h.inseridas.push({ tabela, ...linha });
          return {
            select: () => ({ single: async () => ({ data: { id: "org-nova", slug: "clinica" }, error: null }) }),
            then: (ok: (v: unknown) => unknown) => ok({ error: null }),
          };
        },
      };
      return chain;
    },
  }),
}));

const { ensureTenantForUser } = await import("@/lib/auth/provision");
const { ligarInterfaceNovaNaEmpresaCriada } = await import("./empresa-nova");

beforeEach(() => {
  h.inseridas = [];
});

describe("comInterfaceNova", () => {
  it("liga a chave e mantém o resto de settings", () => {
    expect(comInterfaceNova()).toEqual({ interface_nova: true });
    expect(comInterfaceNova({ provisioning: { integration: "x" } })).toEqual({
      provisioning: { integration: "x" },
      interface_nova: true,
    });
    expect(comInterfaceNova({ interface_nova: false }).interface_nova).toBe(true);
  });
});

describe("empresa criada pelo cadastro abre na interface nova", () => {
  it("a organização nasce com interface_nova true", async () => {
    await ensureTenantForUser({
      id: "user-1",
      email: "dona@clinica.test",
      user_metadata: { org_name: "Clínica Sorriso" },
    } as Parameters<typeof ensureTenantForUser>[0]);
    const org = h.inseridas.find((l) => l.tabela === "organizations");
    expect((org?.settings as { interface_nova?: unknown } | undefined)?.interface_nova).toBe(true);
  });

  it("o plano escolhido no cadastro continua gravado junto", async () => {
    await ensureTenantForUser({
      id: "user-2",
      email: "dono@escola.test",
      user_metadata: { org_name: "Escola", cobranca_plan_id: "plano-1" },
    } as Parameters<typeof ensureTenantForUser>[0]);
    const org = h.inseridas.find((l) => l.tabela === "organizations");
    expect(org?.settings).toEqual({ cobranca_signup_plan_id: "plano-1", interface_nova: true });
  });
});

describe("empresa criada pelo painel do dono", () => {
  it("liga a chave sem apagar o que a função SQL gravou", async () => {
    const gravado: Record<string, unknown>[] = [];
    const admin = {
      from: () => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: { settings: { plan: "pro", llm: { provider: "anthropic" } } }, error: null }),
          update: (linha: Record<string, unknown>) => {
            gravado.push(linha);
            return { eq: async () => ({ error: null }) };
          },
        };
        return chain;
      },
      // Mescla de primeiro nível (migration 9971): só a chave nova vai ao
      // banco, e o que a função SQL gravou fica onde está.
      rpc: async (_nome: string, args: { p_org: string; p_patch: Record<string, unknown> }) => {
        gravado.push({ org: args.p_org, patch: args.p_patch });
        return { data: args.p_patch, error: null };
      },
    };
    expect(await ligarInterfaceNovaNaEmpresaCriada(admin as never, "org-1")).toBe(true);
    expect(gravado).toEqual([{ org: "org-1", patch: { interface_nova: true } }]);
  });
});

describe("cerca: todo INSERT em organizations passa pela chave", () => {
  it("nenhum arquivo do app ou da instalação cria empresa sem comInterfaceNova", () => {
    // Em `scripts/` só a instalação cria empresa de verdade; seeds e provas são de teste.
    const arquivos = ["app", "lib"].flatMap((pasta) =>
      (readdirSync(join(process.cwd(), pasta), { recursive: true, encoding: "utf8" }) as string[])
        .map((f) => `${pasta}/${f}`)
        .filter((f) => /\.(ts|tsx|mjs)$/.test(f) && !f.includes(".test.")),
    );
    arquivos.push("scripts/bootstrap-owner.ts");
    const semChave: string[] = [];
    for (const arquivo of arquivos) {
      const fonte = readFileSync(join(process.cwd(), arquivo), "utf8");
      if (!/from\("organizations"\)\s*\.insert\(/.test(fonte)) continue;
      if (!fonte.includes("comInterfaceNova(")) semChave.push(arquivo);
    }
    expect(semChave).toEqual([]);
  });

  it("o painel do dono liga a chave depois da função SQL", () => {
    const rota = readFileSync(join(process.cwd(), "app/api/v1/admin/tenants/route.ts"), "utf8");
    expect(rota).toContain("ligarInterfaceNovaNaEmpresaCriada(admin, org.id)");
  });
});
