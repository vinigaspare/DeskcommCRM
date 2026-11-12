/**
 * A empresa do cadastro nasce pela função sob trava, com o nome na régua da tela.
 *
 * - O nome vem de `user_metadata.org_name`, que uma conta criada direto no GoTrue
 *   escreve como quiser: passa por `organizationNameSchema`, e fora dela cai no
 *   padrão (a parte do e-mail, ou "Minha empresa").
 * - Criar empresa e vínculo é uma chamada só (`fn_provisionar_empresa_do_cadastro`),
 *   e quando ela responde que outro pedido já criou, nada de auditoria de criação.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  chamadas: [] as { fn: string; args: Record<string, unknown> }[],
  resposta: { data: null as unknown, error: null as null | { message: string } },
  audit: vi.fn(async () => undefined),
}));

vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/auth/cache-curto", () => ({ invalidarUsuario: () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      h.chamadas.push({ fn, args });
      return h.resposta;
    },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: null, error: null }),
        insert: () => {
          throw new Error("a empresa do cadastro não nasce mais por insert direto");
        },
      };
      return q;
    },
  }),
}));

const { ensureTenantForUser, nomeDaEmpresaDoCadastro } = await import("./provision");

beforeEach(() => {
  h.chamadas = [];
  h.audit.mockClear();
  h.resposta = { data: { organization_id: "fa500000-0000-4000-8000-0000000000c1", slug: "clinica", provisioned: true }, error: null };
});

describe("nome da empresa do cadastro", () => {
  it("nome válido passa, sem os espaços das pontas", () => {
    expect(nomeDaEmpresaDoCadastro({ email: "a@b.test", user_metadata: { org_name: "  Clínica Sorriso  " } })).toBe("Clínica Sorriso");
  });

  it("nome fora da régua cai na parte do e-mail", () => {
    expect(nomeDaEmpresaDoCadastro({ email: "dona.clinica@b.test", user_metadata: { org_name: "x".repeat(5000) } })).toBe("dona.clinica");
    expect(nomeDaEmpresaDoCadastro({ email: "dona.clinica@b.test", user_metadata: { org_name: { nao: "texto" } } })).toBe("dona.clinica");
  });

  it("sem nome nem e-mail aproveitável, o padrão", () => {
    expect(nomeDaEmpresaDoCadastro({ email: "a@b.test", user_metadata: {} })).toBe("Minha empresa");
  });
});

describe("ensureTenantForUser", () => {
  it("cria pela função sob trava, com o nome validado e a chave da interface nova", async () => {
    const r = await ensureTenantForUser({ id: "u-1", email: "dona@clinica.test", user_metadata: { org_name: "y".repeat(300) } });

    expect(r).toEqual({ provisioned: true, organizationId: "fa500000-0000-4000-8000-0000000000c1" });
    expect(h.chamadas).toHaveLength(1);
    expect(h.chamadas[0]!.fn).toBe("fn_provisionar_empresa_do_cadastro");
    expect(h.chamadas[0]!.args).toMatchObject({ p_user: "u-1", p_nome: "dona", p_slug_base: "dona" });
    expect((h.chamadas[0]!.args.p_settings as { interface_nova?: boolean }).interface_nova).toBe(true);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "tenant.created_by_signup" }));
  });

  it("outro pedido da mesma conta já criou: devolve a empresa dele e não audita criação", async () => {
    h.resposta = { data: { organization_id: "fa500000-0000-4000-8000-0000000000c2", provisioned: false }, error: null };
    const r = await ensureTenantForUser({ id: "u-2", email: "dono@escola.test", user_metadata: { org_name: "Escola" } });

    expect(r).toEqual({ provisioned: false, organizationId: "fa500000-0000-4000-8000-0000000000c2" });
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("erro da função sobe, como o insert que falhava subia", async () => {
    h.resposta = { data: null, error: { message: "banco fora" } };
    await expect(ensureTenantForUser({ id: "u-3", email: "a@b.test" })).rejects.toThrow(/banco fora/);
  });
});
