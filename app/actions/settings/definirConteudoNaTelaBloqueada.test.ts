/**
 * A gravação do que aparece com a tela bloqueada (settings.notificacoes).
 *
 * O que se prova: só admin grava, o org vem da sessão, o merge do jsonb
 * preserva o resto, a troca audita com anterior/novo, e regravar o mesmo valor
 * não escreve nem audita.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  audit: vi.fn(),
  loadAuthUser: vi.fn(),
  resolveActiveOrg: vi.fn(),
  mfaEmDivida: vi.fn(),
  createAdminClient: vi.fn(),
  supportWriteError: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: mocks.loadAuthUser,
  resolveActiveOrg: mocks.resolveActiveOrg,
  mfaEmDivida: mocks.mfaEmDivida,
}));
vi.mock("@/lib/impersonate/support", () => ({ supportWriteError: mocks.supportWriteError }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));

import { definirConteudoNaTelaBloqueada } from "./definirConteudoNaTelaBloqueada";

const USER = { id: "00000000-0000-4000-8000-000000000001", support: null };
const ORG = "11111111-1111-4111-8111-111111111111";

const SETTINGS_ATUAL = {
  security: { mfa_required: true },
  routing: { mode: "round_robin" },
  notificacoes: { outra: 1 },
};

/**
 * Leitura por `from("organizations")`; escrita pela mescla atômica do banco
 * (`fn_mesclar_settings_da_organizacao`), que o dublê emula sobre o settings que
 * guarda: topo `{ ...atual, ...p_patch }`, depois tira `p_remover`. Rpc com
 * outro nome lança, para não mascarar chamada nova.
 */
function adminQueGrava() {
  let atual: Record<string, unknown> = structuredClone(SETTINGS_ATUAL);
  const gravado = {
    updates: [] as Array<{ id: unknown; patch: unknown; remover: unknown; settings: unknown }>,
    leituras: [] as unknown[],
  };
  const admin = {
    from(table: string) {
      expect(table).toBe("organizations");
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (_col: string, id: unknown) => {
        gravado.leituras.push(id);
        return b;
      };
      b.maybeSingle = async () => ({ data: { settings: structuredClone(atual) }, error: null });
      return b;
    },
    async rpc(nome: string, args: { p_org: string; p_patch: Record<string, unknown>; p_remover: string[] }) {
      if (nome !== "fn_mesclar_settings_da_organizacao") throw new Error(`rpc não dublada no teste: ${nome}`);
      const novo: Record<string, unknown> = { ...atual, ...args.p_patch };
      for (const chave of args.p_remover) delete novo[chave];
      atual = novo;
      gravado.updates.push({ id: args.p_org, patch: args.p_patch, remover: args.p_remover, settings: structuredClone(novo) });
      return { data: structuredClone(novo), error: null };
    },
  };
  return { admin, gravado };
}

let fake: ReturnType<typeof adminQueGrava>;

beforeEach(() => {
  vi.clearAllMocks();
  fake = adminQueGrava();
  mocks.createAdminClient.mockReturnValue(fake.admin);
  mocks.loadAuthUser.mockResolvedValue(USER);
  mocks.resolveActiveOrg.mockResolvedValue({ orgId: ORG, role: "admin" });
  mocks.mfaEmDivida.mockResolvedValue(false);
  mocks.supportWriteError.mockReturnValue(null);
});

describe("definirConteudoNaTelaBloqueada", () => {
  it("valor fora do enum é recusado sem tocar no banco", async () => {
    expect(await definirConteudoNaTelaBloqueada("tudo" as never)).toEqual({ ok: false, erro: "invalido" });
    expect(mocks.loadAuthUser).not.toHaveBeenCalled();
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it.each(["viewer", "agent", "manager"])("%s é recusado", async (role) => {
    mocks.resolveActiveOrg.mockResolvedValue({ orgId: ORG, role });
    expect(await definirConteudoNaTelaBloqueada("oculto")).toEqual({ ok: false, erro: "sem_permissao" });
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("acompanhamento somente leitura é recusado", async () => {
    mocks.supportWriteError.mockReturnValue("somente leitura");
    expect(await definirConteudoNaTelaBloqueada("oculto")).toEqual({ ok: false, erro: "somente_leitura" });
  });

  it("sem sessão e sem empresa", async () => {
    mocks.loadAuthUser.mockResolvedValueOnce(null);
    expect(await definirConteudoNaTelaBloqueada("oculto")).toEqual({ ok: false, erro: "sessao" });
    mocks.resolveActiveOrg.mockResolvedValueOnce(null);
    expect(await definirConteudoNaTelaBloqueada("oculto")).toEqual({ ok: false, erro: "sem_empresa" });
  });

  it("verificação em duas etapas pendente é recusada", async () => {
    mocks.mfaEmDivida.mockResolvedValue(true);
    expect(await definirConteudoNaTelaBloqueada("oculto")).toEqual({ ok: false, erro: "mfa" });
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("mesmo valor do vigente (o padrão 'nome'): sem escrita e sem audit", async () => {
    expect(await definirConteudoNaTelaBloqueada("nome")).toEqual({ ok: true, valor: "nome", mudou: false });
    expect(fake.gravado.updates).toEqual([]);
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("valor novo: grava no org da sessão preservando o resto, audita e revalida", async () => {
    expect(await definirConteudoNaTelaBloqueada("oculto")).toEqual({ ok: true, valor: "oculto", mudou: true });
    expect(fake.gravado.leituras).toEqual([ORG]);
    // Só a chave `notificacoes` vai ao banco; o resto sobrevive pela mescla.
    expect(fake.gravado.updates).toEqual([
      {
        id: ORG,
        patch: { notificacoes: { outra: 1, conteudo_na_tela_bloqueada: "oculto" } },
        remover: [],
        settings: {
          security: { mfa_required: true },
          routing: { mode: "round_robin" },
          notificacoes: { outra: 1, conteudo_na_tela_bloqueada: "oculto" },
        },
      },
    ]);
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "notificacoes.tela_bloqueada_alterada",
        actorUserId: USER.id,
        organizationId: ORG,
        resourceType: "organization",
        resourceId: ORG,
        metadata: { anterior: "nome", novo: "oculto" },
      }),
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/app/settings/notifications");
  });
});
