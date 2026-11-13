/**
 * CONVITE REVOGADO NÃO VIRA VÍNCULO — a porta onde a LINHA é consultada.
 *
 * ## Por que esta cerca existe
 *
 * Revogar um convite é um ato de segurança: alguém que ia entrar não vai mais.
 * O token, porém, continua na caixa de e-mail da pessoa, e ele é um HMAC com
 * validade — `verifyInviteToken` confere ASSINATURA e `exp`, e mais nada
 * (`lib/auth/invite-token.ts`). Nenhuma verificação de token sabe que o convite
 * morreu: quem sabe é a linha em `team_invites`.
 *
 * Esta casa já pagou uma vez por isso. O cabeçalho do módulo conta: a checagem
 * nasceu no BOTÃO de aceite (PR #664), e quem chegasse pelo OUTRO caminho —
 * confirmar o e-mail — passava por cima dela. Era o caminho de quem ainda não
 * tem conta, ou seja, o caso comum.
 *
 * Medido em 2026-09-14: o módulo não tinha arquivo de teste nenhum. É a peça de
 * que a segurança de `/auth/confirm` inteiramente depende — a cerca de lá
 * (`tests/unit/convite-revogado-nao-da-acesso.test.ts`) precisa mockar este
 * módulo para medir o degradê, então só este arquivo prova que a recusa existe.
 *
 * ## Comando
 *
 *     npx vitest run lib/auth/aplicar-convite.test.ts
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "33333333-3333-4333-8333-333333333333";
const CONVITE = "22222222-2222-4222-8222-222222222222";
const USUARIO_ID = "11111111-1111-4111-8111-111111111111";

const PAYLOAD = {
  invite_id: CONVITE,
  email: "revogada@example.com",
  organization_id: ORG,
  role: "manager" as const,
  exp: Math.floor(Date.now() / 1000) + 3600,
};

vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async () => undefined),
  isServiceRoleConfigured: vi.fn(() => true),
}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: vi.fn() })),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/cookie-secure", () => ({ cookieSecure: () => false }));

/** A RPC que efetiva o vínculo — o ato que um revogado não pode alcançar. */
const rpcDoAceite = vi.fn(async (_nome: string, _args?: Record<string, unknown>) => ({
  data: { id: "m1", changed: true },
  error: null,
}));

type LinhaDoConvite = {
  email: string;
  role: string;
  interface_settings: unknown;
  invited_by: string | null;
  expires_at: string;
  accepted_at: string | null;
  accepted_by: string | null;
  revoked_at: string | null;
};

/** A linha que o administrador abriu para este token: aberta, mesmo e-mail, no prazo. */
function linhaAberta(over: Partial<LinhaDoConvite> = {}): LinhaDoConvite {
  return {
    email: PAYLOAD.email,
    role: PAYLOAD.role,
    interface_settings: { preset: "completa" },
    invited_by: null,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    accepted_at: null,
    accepted_by: null,
    revoked_at: null,
    ...over,
  };
}

/**
 * Dublê do admin client. `select` devolve a linha de `team_invites` pedida;
 * `update` (o fechamento do convite) aceita e não diz nada.
 */
function adminComConvite(linha: LinhaDoConvite | null) {
  const cadeiaDeUpdate = () => {
    const c: Record<string, unknown> = {};
    for (const m of ["eq", "is"]) c[m] = () => c;
    c.then = (r: (v: unknown) => unknown) => r({ data: null, error: null });
    return c;
  };
  return {
    from: () => ({
      select: () => {
        const c: Record<string, unknown> = {};
        for (const m of ["eq", "is"]) c[m] = () => c;
        c.maybeSingle = async () => ({ data: linha, error: null });
        return c;
      },
      update: cadeiaDeUpdate,
    }),
    rpc: rpcDoAceite,
  };
}

async function aplicar(linha: LinhaDoConvite | null) {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  vi.mocked(createAdminClient).mockReturnValue(adminComConvite(linha) as never);
  const { aplicarConvite } = await import("@/lib/auth/aplicar-convite");
  return aplicarConvite({ userId: USUARIO_ID, payload: PAYLOAD });
}

describe("aplicarConvite consulta a LINHA, não só o token", () => {
  beforeEach(() => vi.clearAllMocks());

  it("⭐ convite REVOGADO é recusado, e o vínculo nunca chega a ser tentado", async () => {
    const r = await aplicar(linhaAberta({ revoked_at: "2026-09-13T10:00:00Z" }));

    expect(
      r,
      "um convite revogado virou vínculo: quem foi desconvidado entra na organização assim mesmo, com o papel que o token carrega",
    ).toEqual({ ok: false, motivo: "invalid_or_expired" });
    expect(
      rpcDoAceite,
      "`fn_accept_team_invite` foi chamada para um convite revogado — a recusa passou a depender inteiramente da função do banco, e a checagem deste módulo não está fazendo nada",
    ).not.toHaveBeenCalled();
  });

  it("convite VIVO passa — o par de vacuidade, senão o caso acima não prova nada", async () => {
    const r = await aplicar(linhaAberta());

    expect(
      r.ok,
      "nem o convite vivo passa: a sonda recusa tudo, e o caso da revogação está verde pelo motivo errado",
    ).toBe(true);
    expect(rpcDoAceite).toHaveBeenCalled();
  });

  // Lote 6: a linha virou obrigatória. O token prova só a assinatura, e a chave
  // que assina também autentica outras chamadas do servidor; sem a linha que um
  // administrador abriu, nenhum token vira vínculo. Este caso dizia o contrário
  // (convite sem linha seguia) e mudou com a decisão.
  it("⭐ convite SEM linha é recusado e o vínculo nunca é tentado", async () => {
    expect(await aplicar(null)).toEqual({ ok: false, motivo: "invalid_or_expired" });
    expect(rpcDoAceite).not.toHaveBeenCalled();
  });

  it("⭐ o papel, a interface e quem convidou vêm da LINHA, não do token", async () => {
    // Reconvidar o mesmo e-mail com papel menor renova a mesma linha: o link do
    // primeiro envio (token com `manager`) passa a dar o papel de agora.
    const CONVIDOU = "44444444-4444-4444-8444-444444444444";
    const r = await aplicar(
      linhaAberta({ role: "agent", invited_by: CONVIDOU, interface_settings: { preset: "atendimento" } }),
    );
    expect(r.ok).toBe(true);
    expect(rpcDoAceite).toHaveBeenCalledWith(
      "fn_accept_team_invite",
      expect.objectContaining({
        p_role: "agent",
        p_invited_by: CONVIDOU,
        p_interface_settings: { preset: "atendimento" },
      }),
    );
  });

  it("linha de outro e-mail, vencida ou já aceita por outra pessoa é recusada", async () => {
    for (const linha of [
      linhaAberta({ email: "outra@example.com" }),
      linhaAberta({ expires_at: new Date(Date.now() - 1000).toISOString() }),
      linhaAberta({ accepted_at: "2026-11-01T00:00:00Z", accepted_by: "55555555-5555-4555-8555-555555555555" }),
    ]) {
      expect(await aplicar(linha)).toEqual({ ok: false, motivo: "invalid_or_expired" });
    }
    expect(rpcDoAceite).not.toHaveBeenCalled();
  });

  it("o replay de quem já aceitou segue idempotente", async () => {
    const r = await aplicar(linhaAberta({ accepted_at: "2026-11-01T00:00:00Z", accepted_by: USUARIO_ID }));
    expect(r.ok).toBe(true);
  });

  it("e-mail da linha compara sem diferenciar maiúscula", async () => {
    expect((await aplicar(linhaAberta({ email: "Revogada@Example.com" }))).ok).toBe(true);
  });

  it("a recusa da própria função do banco (42501) também não é vínculo", async () => {
    // Segunda linha de defesa: mesmo que a linha diga que o convite vive, a
    // `fn_accept_team_invite` recusa quem foi revogado DEPOIS da emissão. O
    // código 42501 é recusa de política, e não pode virar 500.
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = adminComConvite(linhaAberta());
    admin.rpc = vi.fn(async () => ({ data: null, error: { code: "42501" } })) as never;
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const { aplicarConvite } = await import("@/lib/auth/aplicar-convite");
    expect(await aplicarConvite({ userId: USUARIO_ID, payload: PAYLOAD })).toEqual({
      ok: false,
      motivo: "invalid_or_expired",
    });
  });

  it("⭐ PT402 do gatilho de assentos vira limite_do_plano — não é 'convite vencido' nem 500", async () => {
    // Spec da cobrança §5 e decisão D-10: a trava de verdade do limite de
    // pessoas é no ACEITE. Sem este ramo, quem aceita lia "o convite pode ter
    // vencido" e pedia um link novo — que falharia igual.
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = adminComConvite(linhaAberta());
    admin.rpc = vi.fn(async () => ({
      data: null,
      error: { code: "PT402", message: "limite_do_plano:assentos:3" },
    })) as never;
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const { aplicarConvite } = await import("@/lib/auth/aplicar-convite");
    expect(await aplicarConvite({ userId: USUARIO_ID, payload: PAYLOAD })).toEqual({
      ok: false,
      motivo: "limite_do_plano",
    });
  });
});
