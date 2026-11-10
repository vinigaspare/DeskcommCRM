/**
 * POST/GET /api/v1/system/relogio/tick roda as tarefas de minuto da instalação
 * inteira. Quem dispara: o segredo interno (cron externo) ou o administrador da
 * instalação. Admin de uma empresa recebe 403 e o tick não roda. E a resposta
 * diz só quais tarefas rodaram e se deram certo: o detalhe de cada uma, que é de
 * todas as empresas, fica no log do servidor.
 *
 * O tick é dublado: nada drena, nada envia.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EscritaDePlatformAdminNegada } from "@/lib/auth/recusa-de-escrita-de-admin";
import type * as PlatformAdmin from "@/lib/auth/requirePlatformAdmin";
import { requireRole } from "@/lib/auth/require-role";
import { requirePlatformAdminEscrita } from "@/lib/auth/requirePlatformAdmin";
import { executarTickDoRelogio } from "@/lib/relogio/executar";

const SEGREDO = "segredo-interno-de-teste-0123456789";

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/env", () => ({ env: { INTERNAL_SECRET: "segredo-interno-de-teste-0123456789" } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/server", () => ({ loadAuthUser: vi.fn(async () => ({ id: "quem-chamou" })) }));
// Admin da empresa ativa: se a rota ainda aceitasse o papel de empresa, passaria.
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/auth/requirePlatformAdmin", async (original) => {
  const real = await original<typeof PlatformAdmin>();
  return { ...real, requirePlatformAdminEscrita: vi.fn() };
});
vi.mock("@/lib/relogio/executar", () => ({ executarTickDoRelogio: vi.fn() }));

const RESULTADO = {
  mexeu: true,
  tarefas: [
    { id: "event-log-drain", ok: true, detalhe: '{"skipped":[{"id":"evento-de-outra-empresa"}]}' },
    { id: "routing-worker", ok: false, detalhe: "falhou no evento evento-de-outra-empresa" },
  ],
};

function pedido(cabecalhos: Record<string, string> = {}) {
  return new NextRequest("http://x/api/v1/system/relogio/tick", { method: "POST", headers: cabecalhos });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(executarTickDoRelogio).mockResolvedValue(RESULTADO as never);
});

describe("quem dispara o tick", () => {
  it("admin de empresa, sem ser da instalação, recebe 403 e o tick não roda", async () => {
    // Quem não é platform admin é redirecionado pelo helper; a rota responde 403.
    vi.mocked(requirePlatformAdminEscrita).mockRejectedValue(new Error("NEXT_REDIRECT"));
    const { POST, GET } = await import("@/app/api/v1/system/relogio/tick/route");
    for (const metodo of [POST, GET]) {
      const res = await metodo(pedido());
      expect(res.status).toBe(403);
    }
    expect(vi.mocked(executarTickDoRelogio)).not.toHaveBeenCalled();
    expect(vi.mocked(requireRole)).not.toHaveBeenCalled();
  });

  it("admin da instalação sem escrita completa recebe a recusa nomeada", async () => {
    vi.mocked(requirePlatformAdminEscrita).mockRejectedValue(new EscritaDePlatformAdminNegada("forbidden_scope"));
    const { POST } = await import("@/app/api/v1/system/relogio/tick/route");
    const res = await POST(pedido());
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("forbidden_scope");
    expect(vi.mocked(executarTickDoRelogio)).not.toHaveBeenCalled();
  });

  it("CONTROLE: admin da instalação dispara", async () => {
    vi.mocked(requirePlatformAdminEscrita).mockResolvedValue({} as never);
    const { POST } = await import("@/app/api/v1/system/relogio/tick/route");
    expect((await POST(pedido())).status).toBe(200);
    expect(vi.mocked(executarTickDoRelogio)).toHaveBeenCalledTimes(1);
  });

  it("CONTROLE: o segredo interno dispara sem sessão", async () => {
    const { POST } = await import("@/app/api/v1/system/relogio/tick/route");
    const res = await POST(pedido({ authorization: `Bearer ${SEGREDO}` }));
    expect(res.status).toBe(200);
    expect(vi.mocked(requirePlatformAdminEscrita)).not.toHaveBeenCalled();
  });
});

describe("o que a resposta devolve", () => {
  it("só o id e o resultado de cada tarefa, sem o detalhe da instalação", async () => {
    const { POST } = await import("@/app/api/v1/system/relogio/tick/route");
    const res = await POST(pedido({ authorization: `Bearer ${SEGREDO}` }));
    const corpo = (await res.json()) as { data: { mexeu: boolean; tarefas: Array<Record<string, unknown>> } };
    expect(corpo.data).toEqual({
      mexeu: true,
      tarefas: [
        { id: "event-log-drain", ok: true },
        { id: "routing-worker", ok: false },
      ],
    });
    expect(JSON.stringify(corpo)).not.toContain("outra-empresa");
  });

  it("a falha do tick não devolve a mensagem de erro", async () => {
    vi.mocked(executarTickDoRelogio).mockRejectedValue(new Error("detalhe interno de outra-empresa"));
    const { POST } = await import("@/app/api/v1/system/relogio/tick/route");
    const res = await POST(pedido({ authorization: `Bearer ${SEGREDO}` }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("outra-empresa");
  });
});
