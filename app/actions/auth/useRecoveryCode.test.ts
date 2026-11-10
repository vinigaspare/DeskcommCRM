/**
 * O código de recuperação desliga o segundo fator. Por isso:
 *
 *  - tem teto de tentativas, por IP e por conta, ANTES da busca da conta;
 *  - a tentativa errada fica na auditoria, não só o acerto;
 *  - o acerto encerra as sessões abertas da conta e avisa a dona por e-mail.
 *
 * O limitador é o de verdade (contador em memória, sem Redis no teste); o que
 * se dubla é o cliente admin, o envio de e-mail e o `headers()` do Next, para
 * escolher o IP de cada tentativa.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { sendEmail } from "@/lib/email/roteador";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/audit", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  audit: vi.fn(async () => undefined),
  isServiceRoleConfigured: () => true,
}));
vi.mock("@/lib/auth/dispositivo-confiavel", () => ({ esquecerDispositivosConfiaveis: vi.fn(async () => undefined) }));
vi.mock("@/lib/branding/saida", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  marcaDaSaida: vi.fn(async () => ({ nome: "Marca", logoUrl: null, accent: "#123456", frente: "#ffffff" })),
}));
vi.mock("@/lib/email/roteador", () => ({ sendEmail: vi.fn(async () => ({ ok: true, via: "smtp" })) }));

const listUsers = vi.fn();
const deleteFactor = vi.fn(async () => ({ error: null }));
const rpc = vi.fn(async () => ({ data: 3, error: null }));
/** O código que a busca encontra: só o "BOMCODE2" existe e está livre. */
const CODIGO_BOM = "BOMCODE2";
let codigoQueExiste: string | null = null;

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: {
      admin: {
        listUsers,
        mfa: {
          listFactors: async () => ({ data: { factors: [{ id: "f1" }, { id: "f2" }] }, error: null }),
          deleteFactor,
        },
      },
    },
    rpc,
    from: () => {
      let hashPedido: unknown = null;
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => {
          if (col === "code_hash") hashPedido = v;
          return q;
        },
        is: () => q,
        limit: () => q,
        update: () => ({ eq: async () => ({ error: null }) }),
        maybeSingle: async () => ({
          data: codigoQueExiste !== null && hashPedido === `hash:${codigoQueExiste}` ? { id: "rc1", used_at: null } : null,
          error: null,
        }),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/auth/recovery-codes", () => ({
  hashRecoveryCode: (c: string) => `hash:${c}`,
  normalizeRecoveryCode: (c: string) => c.trim().toUpperCase(),
}));

function comIp(ip: string) {
  vi.mocked(headers).mockResolvedValue({
    get: (k: string) => (k === "x-forwarded-for" ? ip : null),
  } as never);
}

const acoes = () => vi.mocked(audit).mock.calls.map(([e]) => (e as { action: string }).action);

beforeEach(() => {
  vi.resetModules();
  vi.mocked(audit).mockClear();
  vi.mocked(redirect).mockClear();
  vi.mocked(sendEmail).mockClear();
  listUsers.mockReset();
  listUsers.mockResolvedValue({
    data: { users: [{ id: "u-dona", email: "dona@example.com", user_metadata: { locale: "pt-BR" } }] },
    error: null,
  });
  deleteFactor.mockClear();
  rpc.mockClear();
  codigoQueExiste = CODIGO_BOM;
});

describe("useRecoveryCode: teto de tentativas", () => {
  it("a 6ª tentativa errada do mesmo IP na mesma conta é barrada sem buscar a conta", async () => {
    const { useRecoveryCode: consumir } = await import("./useRecoveryCode");
    comIp("203.0.113.40");
    const r = [];
    for (let i = 0; i < 6; i++) r.push(await consumir({ email: "dona@example.com", code: `ERRADO${i}A` }));

    expect(r.slice(0, 5).map((x) => x?.error)).toEqual(Array(5).fill("invalid_or_used"));
    expect(r[5]?.error).toBe("rate_limited");
    expect(listUsers).toHaveBeenCalledTimes(5);
    expect(acoes().filter((a) => a === "auth.recovery_code_rate_limited")).toHaveLength(1);
  });

  it("as falhas de um IP não trancam a dona, que tenta de outro lugar", async () => {
    const { useRecoveryCode: consumir } = await import("./useRecoveryCode");
    comIp("203.0.113.41");
    for (let i = 0; i < 6; i++) await consumir({ email: "dona@example.com", code: `ERRADO${i}B` });

    comIp("198.51.100.9");
    const r = await consumir({ email: "dona@example.com", code: CODIGO_BOM });
    expect(r).toBeUndefined();
    expect(vi.mocked(redirect)).toHaveBeenCalled();
  });

  it("muitas origens somadas param no teto da conta", async () => {
    const { useRecoveryCode: consumir } = await import("./useRecoveryCode");
    // 4 erros por IP (abaixo do par) em 5 IPs = 20, o teto da conta.
    for (let ip = 0; ip < 5; ip++) {
      comIp(`198.51.100.${ip + 20}`);
      for (let i = 0; i < 4; i++) await consumir({ email: "dona@example.com", code: `ERRAD${ip}${i}C` });
    }
    comIp("198.51.100.99");
    const r = await consumir({ email: "dona@example.com", code: CODIGO_BOM });
    expect(r?.error).toBe("rate_limited");
    expect(deleteFactor).not.toHaveBeenCalled();
  });

  it("a tentativa errada vai para a auditoria, sem o código", async () => {
    const { useRecoveryCode: consumir } = await import("./useRecoveryCode");
    comIp("203.0.113.42");
    await consumir({ email: "dona@example.com", code: "ERRADO9D" });
    await consumir({ email: "ninguem@example.com", code: "ERRADO9E" });

    const falhas = vi
      .mocked(audit)
      .mock.calls.map(([e]) => e as { action: string; metadata: Record<string, unknown> })
      .filter((e) => e.action === "auth.recovery_code_failed");
    expect(falhas.map((f) => f.metadata.motivo)).toEqual(["codigo_invalido", "conta_desconhecida"]);
    expect(JSON.stringify(falhas)).not.toContain("ERRADO9");
    expect(JSON.stringify(falhas)).not.toContain("dona@example.com");
  });
});

describe("useRecoveryCode: o acerto", () => {
  it("remove os fatores, encerra as sessões da conta e avisa a dona por e-mail", async () => {
    const { useRecoveryCode: consumir } = await import("./useRecoveryCode");
    comIp("203.0.113.43");
    await consumir({ email: "dona@example.com", code: CODIGO_BOM });

    expect(deleteFactor).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith("fn_encerrar_sessoes_do_usuario", { p_user_id: "u-dona" });
    expect(vi.mocked(sendEmail)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendEmail).mock.calls[0]![0].to).toBe("dona@example.com");

    const usado = vi
      .mocked(audit)
      .mock.calls.map(([e]) => e as { action: string; metadata: Record<string, unknown> })
      .find((e) => e.action === "auth.recovery_code_used");
    expect(usado?.metadata).toMatchObject({ sessoes_encerradas: 3, aviso_por_email: "enviado" });
  });

  it("sem envio configurado, segue e registra que o aviso não saiu", async () => {
    vi.mocked(sendEmail).mockResolvedValueOnce({ ok: false, error: "not_configured" });
    const { useRecoveryCode: consumir } = await import("./useRecoveryCode");
    comIp("203.0.113.44");
    await consumir({ email: "dona@example.com", code: CODIGO_BOM });

    expect(vi.mocked(redirect)).toHaveBeenCalled();
    const usado = vi
      .mocked(audit)
      .mock.calls.map(([e]) => e as { action: string; metadata: Record<string, unknown> })
      .find((e) => e.action === "auth.recovery_code_used");
    expect(usado?.metadata.aviso_por_email).toBe("sem_envio_configurado");
  });
});
