/**
 * A porta da recuperação de negócio perdido (Nautilus 6.3):
 * `/api/v1/settings/recuperacao`.
 *
 * Prova o merge que preserva as outras chaves do settings, que leitura que
 * falhou não vira gravação, que o corpo passa pela régua de
 * `recuperacaoSchema` (dias crescentes, canal conhecido), que o domínio de
 * e-mail tem de ser verificado e da empresa da SESSÃO, e o papel mínimo de
 * cada verbo. A guarda de suporte é cobrada por
 * `tests/unit/suporte-cobertura-de-efeitos.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { ROLE_RANK, type AuthUser, type Role } from "@/lib/auth/types";
import { dominioVerificado, listarDominios } from "@/lib/email-marketing/dominios";
import { PASSOS_PADRAO } from "@/lib/recuperacao/config";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/email-marketing/dominios", () => ({
  listarDominios: vi.fn(),
  dominioVerificado: vi.fn(),
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const DOMINIO = "33333333-3333-4333-8333-333333333333";
const estado: { settings: Record<string, unknown>; erroDeLeitura: boolean; updates: unknown[] } = {
  settings: {},
  erroDeLeitura: false,
  updates: [],
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () =>
            estado.erroDeLeitura
              ? { data: null, error: { message: "falhou" } }
              : { data: { settings: estado.settings }, error: null },
        }),
      }),
      update: (patch: { settings: Record<string, unknown> }) => ({
        eq: async () => {
          estado.updates.push(patch);
          estado.settings = patch.settings;
          return { error: null };
        },
      }),
    }),
    // Gravação por mescla de primeiro nível (migration 9971): o dublê aplica o
    // patch sobre o estado, como `fn_mesclar_settings_da_organizacao`.
    rpc: async (_nome: string, args: { p_patch: Record<string, unknown>; p_remover: string[] }) => {
      const novo: Record<string, unknown> = { ...estado.settings, ...args.p_patch };
      for (const chave of args.p_remover) delete novo[chave];
      estado.updates.push({ settings: args.p_patch });
      estado.settings = novo;
      return { data: novo, error: null };
    },
  }),
}));

const { GET, PATCH } = await import("@/app/api/v1/settings/recuperacao/route");

function sessao(role: Role) {
  const user: AuthUser = {
    id: "22222222-2222-4222-8222-222222222222",
    email: "a@example.com",
    full_name: null,
    avatar_url: null,
    is_platform_admin: false,
    idioma: "pt-BR" as const,
    organizations: [{ organization_id: ORG, organization_name: "Org", role }],
  };
  vi.mocked(requireRole).mockImplementation(async (min: Role) =>
    ROLE_RANK[role] >= ROLE_RANK[min]
      ? { ok: true, user, org: { orgId: ORG, name: "Org", role } }
      : { ok: false, response: fail("forbidden_role", `Requer role >= ${min}.`, 403, {}) },
  );
}

const patch = (corpo: unknown) =>
  PATCH(
    new NextRequest("http://localhost/api/v1/settings/recuperacao", {
      method: "PATCH",
      body: JSON.stringify(corpo),
      headers: { "content-type": "application/json" },
    }),
  );

const valido = {
  ligada: true,
  passos: [
    { dia: 30, canal: "whatsapp", texto: "Oi, {nome}! {motivo_do_momento}", motivo_do_momento: "Promoção" },
    { dia: 60, canal: "email", texto: "Oi de novo, {nome}." },
    { dia: 90, canal: "ligacao", texto: "Ligar para o cliente." },
  ],
  email: { dominio_id: DOMINIO, remetente: "contato", nome: "Loja", assunto: "Saudades" },
};

beforeEach(() => {
  estado.settings = { routing: { mode: "round_robin" }, campanhas: { x: 1 } };
  estado.erroDeLeitura = false;
  estado.updates = [];
  vi.mocked(audit).mockClear();
  vi.mocked(dominioVerificado).mockReset();
  vi.mocked(listarDominios).mockReset();
});

describe("/api/v1/settings/recuperacao", () => {
  it("GET sem a chave devolve o padrão desligado e só os domínios verificados", async () => {
    sessao("viewer");
    vi.mocked(listarDominios).mockResolvedValue([
      { id: DOMINIO, dominio: "loja.com.br", status: "verified" },
      { id: "44444444-4444-4444-8444-444444444444", dominio: "outro.com", status: "pending" },
    ] as Awaited<ReturnType<typeof listarDominios>>);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
    const corpo = await res.json();
    expect(corpo.data.config.ligada).toBe(false);
    expect(corpo.data.config.passos).toEqual(PASSOS_PADRAO);
    expect(corpo.data.dominios_verificados).toEqual([{ id: DOMINIO, dominio: "loja.com.br" }]);
    expect(vi.mocked(listarDominios)).toHaveBeenCalledWith(expect.anything(), ORG);
  });

  it("PATCH grava a chave SEM apagar as outras, e audita só a forma", async () => {
    sessao("manager");
    vi.mocked(dominioVerificado).mockResolvedValue({ id: DOMINIO, dominio: "loja.com.br" });
    const res = await patch(valido);
    expect(res.status).toBe(200);
    expect(estado.settings.routing).toEqual({ mode: "round_robin" });
    expect(estado.settings.campanhas).toEqual({ x: 1 });
    expect(estado.settings.recuperacao).toEqual(valido);
    expect(vi.mocked(dominioVerificado)).toHaveBeenCalledWith(expect.anything(), ORG, DOMINIO);
    const chamada = vi.mocked(audit).mock.calls[0]![0];
    expect(chamada).toMatchObject({
      action: "settings.recuperacao_updated",
      organizationId: ORG,
      metadata: { ligada: true, dias: [30, 60, 90], canais: ["whatsapp", "email", "ligacao"], com_remetente_de_email: true },
    });
    expect(JSON.stringify(chamada.metadata)).not.toContain("Oi,");
  });

  it("PATCH recusa domínio que não é da empresa ou não foi verificado (422) e não grava", async () => {
    sessao("manager");
    vi.mocked(dominioVerificado).mockResolvedValue(null);
    expect((await patch(valido)).status).toBe(422);
    expect(estado.updates).toHaveLength(0);
  });

  it("PATCH sem domínio não consulta domínio nenhum", async () => {
    sessao("manager");
    const res = await patch({ ...valido, email: { dominio_id: null, remetente: null, nome: null, assunto: null } });
    expect(res.status).toBe(200);
    expect(vi.mocked(dominioVerificado)).not.toHaveBeenCalled();
  });

  it.each([
    ["dias fora de ordem", { ...valido, passos: [valido.passos[1], valido.passos[0]] }],
    ["canal desconhecido", { ...valido, passos: [{ dia: 30, canal: "sms", texto: "Oi" }] }],
    ["dia acima de 365", { ...valido, passos: [{ dia: 400, canal: "whatsapp", texto: "Oi" }] }],
    ["texto vazio", { ...valido, passos: [{ dia: 30, canal: "whatsapp", texto: "   " }] }],
    ["sem passo", { ...valido, passos: [] }],
    ["remetente com @", { ...valido, email: { ...valido.email, remetente: "a@b.com" } }],
    ["ligada como texto", { ...valido, ligada: "true" }],
  ])("PATCH recusa %s (422) e não grava", async (_rotulo, corpo) => {
    sessao("manager");
    vi.mocked(dominioVerificado).mockResolvedValue({ id: DOMINIO, dominio: "loja.com.br" });
    expect((await patch(corpo)).status).toBe(422);
    expect(estado.updates).toHaveLength(0);
  });

  it("leitura que falhou NÃO vira gravação (apagaria o settings inteiro)", async () => {
    sessao("manager");
    vi.mocked(dominioVerificado).mockResolvedValue({ id: DOMINIO, dominio: "loja.com.br" });
    estado.erroDeLeitura = true;
    expect((await patch(valido)).status).toBe(500);
    expect(estado.updates).toHaveLength(0);
  });

  it("atendente (agent) lê, mas não grava", async () => {
    sessao("agent");
    vi.mocked(listarDominios).mockResolvedValue([]);
    expect((await GET()).status).toBe(200);
    expect((await patch(valido)).status).toBe(403);
    expect(estado.updates).toHaveLength(0);
  });
});
