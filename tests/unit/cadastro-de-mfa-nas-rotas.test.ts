/**
 * A POLÍTICA DE CADASTRO DE MFA VALE NAS ROTAS, NÃO SÓ NO LAYOUT.
 *
 * Quem a empresa (ou a plataforma) obriga a cadastrar o segundo fator e, passada
 * a carência, não cadastrou recebe 403 `mfa_enrollment_required` com sessão de
 * cookie, em `requireRole`, em `orgAtivaDaApi` e nas rotas que deixam a RLS
 * recortar. A pergunta é nova e separada de `mfaEmDivida`, que segue sem
 * consultar a política.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/auth/cadastro-de-mfa-na-sessao");

vi.mock("@/lib/auth/server", () => ({
  mfaEmDivida: vi.fn(async () => false),
  mfaEmDividaEstrita: vi.fn(async () => false),
  loadAuthUser: vi.fn(),
  orgAtivaSemPortao: vi.fn(),
  isMfaEnrolled: vi.fn(async () => false),
  exigenciaDeMfa: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));

import { orgAtivaDaApi, requireRole } from "@/lib/auth/require-role";
import { recusaDeCadastroDeMfaDaSessao } from "@/lib/auth/cadastro-de-mfa-na-sessao";
import { esquecerTudo, invalidarOrg } from "@/lib/auth/cache-curto";
import {
  exigenciaDeMfa,
  isMfaEnrolled,
  loadAuthUser,
  mfaEmDivida,
  orgAtivaSemPortao,
} from "@/lib/auth/server";
import { audit } from "@/lib/audit";
import { createClient } from "@/lib/supabase/server";
import type { AuthUser, Role } from "@/lib/auth/types";

const USER_ID = "fa430000-0000-4000-8000-000000000001";
const ORG_ID = "fa430000-0000-4000-8000-000000000002";

function usuario(role: Role, platformAdmin = false): AuthUser {
  return {
    id: USER_ID,
    email: "pessoa@example.com",
    full_name: null,
    avatar_url: null,
    is_platform_admin: platformAdmin,
    platform_admin_scope: platformAdmin ? "full" : null,
    idioma: "pt-BR" as const,
    organizations: [{ organization_id: ORG_ID, organization_name: "Org", role, org_status: "active" }],
  } as AuthUser;
}

function sessao(role: Role, opts: { bloqueia: boolean; temFator?: boolean; platformAdmin?: boolean }) {
  vi.mocked(loadAuthUser).mockResolvedValue(usuario(role, opts.platformAdmin));
  vi.mocked(orgAtivaSemPortao).mockResolvedValue({ orgId: ORG_ID, name: "Org", role, org_status: "active" });
  vi.mocked(isMfaEnrolled).mockResolvedValue(opts.temFator ?? false);
  vi.mocked(exigenciaDeMfa).mockResolvedValue({ exige: opts.bloqueia, bloqueia: opts.bloqueia, prazoAte: null });
  vi.mocked(createClient).mockResolvedValue({
    rpc: vi.fn(async (fn: string) =>
      fn === "fn_user_role_in_org" ? { data: role, error: null } : { data: null, error: null },
    ),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

async function codigo(res: { ok: boolean; response?: Response }) {
  if (res.ok || !res.response) return null;
  return { status: res.response.status, corpo: await res.response.json() };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(mfaEmDivida).mockResolvedValue(false);
  esquecerTudo();
});

describe("requireRole cobra a política de cadastro", () => {
  it("obrigado, sem fator e fora da carência: 403 mfa_enrollment_required com o caminho do cadastro", async () => {
    sessao("agent", { bloqueia: true });
    const r = await codigo(await requireRole("viewer", { requestId: "req-c1" }));
    expect(r?.status).toBe(403);
    expect(r?.corpo.error.code).toBe("mfa_enrollment_required");
    expect(r?.corpo.error.details).toEqual({ caminho: "/app/settings/security" });
    expect(vi.mocked(audit).mock.calls.map(([e]) => e.metadata)).toContainEqual({
      reason: "mfa_enrollment_required",
    });
  });

  it("a política é perguntada com o papel EFETIVO do banco e a org ativa", async () => {
    sessao("manager", { bloqueia: true });
    await requireRole("viewer");
    expect(exigenciaDeMfa).toHaveBeenCalledWith("manager", false, USER_ID, ORG_ID);
  });

  it("com fator cadastrado não há dívida de cadastro, e a política nem é lida", async () => {
    sessao("admin", { bloqueia: true, temFator: true });
    const res = await requireRole("admin");
    expect(res.ok).toBe(true);
    expect(exigenciaDeMfa).not.toHaveBeenCalled();
  });

  it("dentro da carência (exige sem bloquear) a rota passa", async () => {
    sessao("agent", { bloqueia: false });
    vi.mocked(exigenciaDeMfa).mockResolvedValue({ exige: true, bloqueia: false, prazoAte: new Date() });
    expect((await requireRole("agent")).ok).toBe(true);
  });

  it("papel insuficiente continua 403 forbidden_role, sem revelar o estado de MFA", async () => {
    sessao("viewer", { bloqueia: true });
    const r = await codigo(await requireRole("manager"));
    expect(r?.corpo.error.code).toBe("forbidden_role");
  });

  it("não mexe em mfaEmDivida: quem tem fator e não provou segue em mfa_required", async () => {
    sessao("admin", { bloqueia: true, temFator: true });
    vi.mocked(mfaEmDivida).mockResolvedValue(true);
    const r = await codigo(await requireRole("admin"));
    expect(r?.corpo.error.code).toBe("mfa_required");
  });

  it("platform admin pelo atalho também é cobrado quando a plataforma obriga", async () => {
    sessao("viewer", { bloqueia: true, platformAdmin: true });
    const r = await codigo(await requireRole("admin", { allowPlatformAdmin: true }));
    expect(r?.corpo.error.code).toBe("mfa_enrollment_required");
  });
});

describe("as outras portas da sessão", () => {
  it("orgAtivaDaApi recusa do mesmo jeito", async () => {
    sessao("agent", { bloqueia: true });
    const r = await codigo(await orgAtivaDaApi(usuario("agent")));
    expect(r?.status).toBe(403);
    expect(r?.corpo.error.code).toBe("mfa_enrollment_required");
  });

  it("orgAtivaDaApi sem dívida devolve a org", async () => {
    sessao("agent", { bloqueia: false });
    const res = await orgAtivaDaApi(usuario("agent"));
    expect(res.ok && res.org?.orgId).toBe(ORG_ID);
  });

  it("a rota que deixa a RLS recortar recusa pela sessão; sem usuário, quem responde é a rota", async () => {
    sessao("viewer", { bloqueia: true });
    const recusa = await recusaDeCadastroDeMfaDaSessao("req-c2");
    expect(recusa?.status).toBe(403);
    vi.mocked(loadAuthUser).mockResolvedValue(null);
    expect(await recusaDeCadastroDeMfaDaSessao()).toBeNull();
  });
});

describe("a resposta da política no cache curto", () => {
  it("a mudança da regra pela tela de Segurança (invalidarOrg) vale na requisição seguinte", async () => {
    sessao("agent", { bloqueia: false });
    expect((await requireRole("agent")).ok).toBe(true);
    vi.mocked(exigenciaDeMfa).mockResolvedValue({ exige: true, bloqueia: true, prazoAte: null });
    invalidarOrg(ORG_ID);
    expect((await codigo(await requireRole("agent")))?.corpo.error.code).toBe("mfa_enrollment_required");
  });

  it("cadastrar o fator libera na hora: o fator nunca vem do cache", async () => {
    sessao("agent", { bloqueia: true });
    expect((await requireRole("agent")).ok).toBe(false);
    vi.mocked(isMfaEnrolled).mockResolvedValue(true);
    expect((await requireRole("agent")).ok).toBe(true);
  });
});
