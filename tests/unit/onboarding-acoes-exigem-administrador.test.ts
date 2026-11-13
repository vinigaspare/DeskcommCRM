/**
 * OS PASSOS DO ONBOARDING SÃO DE QUEM ADMINISTRA A EMPRESA.
 *
 * Cada server action de `app/actions/onboarding/` grava algo da organização
 * (nome e fuso, convites, agente padrão, memória da empresa, chave de IA,
 * quadro, conclusão, estado do wizard) com o client de service role. As rotas
 * REST equivalentes cobram `requireRole("admin")`: papel de administrador e a
 * prova do segundo fator de quem o tem. O guarda compartilhado
 * (`requireOnboardingCtx`) passou a cobrar a mesma régua, porque o layout de
 * `/onboarding` não roda quando a action é chamada direto.
 *
 * O QUE ESTE ARQUIVO MEDE
 * - viewer, agent e manager: toda action recusa ANTES de qualquer efeito
 *   (nenhuma leitura ou escrita no client de service role, nenhum convite
 *   assinado, nenhum e-mail, nenhuma chave guardada, nenhum audit).
 * - convite com papel admin pedido por quem não é admin: recusado.
 * - admin com segundo fator cadastrado e não provado na sessão: recusado.
 * - admin: o convite (inclusive de outro admin) sai, o quadro e a conclusão
 *   chegam ao banco.
 *
 * O QUE NÃO MEDE: a tela (o wizard mostra o código da recusa como já mostrava
 * os outros), o banco real e o layout. A dívida de MFA vem de um dublê de
 * `mfaEmDivida`, cuja régua tem teste próprio.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "a1000000-0000-4000-8000-000000000001";
const USER = "a1000000-0000-4000-8000-0000000000aa";

const mundo = vi.hoisted(() => ({
  papel: "admin" as string,
  mfaEmDivida: false,
  /** Toda chamada ao client de service role: `from:<tabela>` ou `rpc:<nome>`. */
  efeitos: [] as string[],
  redirects: [] as string[],
}));

vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    mundo.redirects.push(destino);
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/cache-curto", () => ({ invalidarOrg: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: vi.fn(async () => ({
    id: USER,
    email: "pessoa@qa.local",
    full_name: "Pessoa",
    is_platform_admin: false,
    platform_admin_scope: null,
    support: null,
    organizations: [
      {
        organization_id: ORG,
        organization_name: "Empresa QA",
        role: mundo.papel,
        org_status: "active",
      },
    ],
  })),
  resolveActiveOrg: vi.fn(async () => ({ orgId: ORG, name: "Empresa QA", role: mundo.papel })),
  mfaEmDivida: vi.fn(async () => mundo.mfaEmDivida),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => {
    throw new Error("os passos do onboarding não usam o client de sessão");
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => clienteFalso() }));
vi.mock("@/lib/auth/invite-token", () => ({
  INVITE_TTL_SECONDS: 3600,
  signInviteToken: vi.fn(() => "token-de-teste"),
}));
vi.mock("@/lib/email/roteador", () => ({ sendEmail: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/branding/saida", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  marcaDaSaida: vi.fn(async () => ({ nome: "Marca", hex: "#000000", logoUrl: null })),
}));
vi.mock("@/lib/ai/credenciais/guardar", () => ({
  MENSAGEM_ASSINATURA_SO_PELO_LOGIN: "só pelo login",
  guardarCredencial: vi.fn(async () => ({ ok: true, last4: "abcd" })),
}));
vi.mock("@/lib/ai/pontos/padrao-da-organizacao", () => ({
  definirPadraoDeIaDaOrganizacao: vi.fn(async () => ({ ok: true, provider: "anthropic", modelo: "m" })),
}));
vi.mock("@/lib/ai/pontos/provedores-oferecidos", () => ({
  MENSAGEM_PROVEDOR_DESLIGADO: "desligado",
  provedorDesligadoNaInstalacao: vi.fn(async () => false),
}));
vi.mock("@/lib/ai/memoria-da-org", () => ({
  publicarMemoriaDaOrg: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/ai/agents/first-publication", () => ({
  publishFirstVersion: vi.fn(async () => ({ published: true })),
}));

import { audit } from "@/lib/audit";
import { signInviteToken } from "@/lib/auth/invite-token";
import { sendEmail } from "@/lib/email/roteador";
import { guardarCredencial } from "@/lib/ai/credenciais/guardar";
import { publicarMemoriaDaOrg } from "@/lib/ai/memoria-da-org";
import { acceptWelcome } from "@/app/actions/onboarding/acceptWelcome";
import { salvarChaveDaIa } from "@/app/actions/onboarding/chaveDaIa";
import { createDefaultAgent, skipAi } from "@/app/actions/onboarding/createDefaultAgent";
import { finishOnboarding } from "@/app/actions/onboarding/finishOnboarding";
import { marcarTesteFeito, pularTeste } from "@/app/actions/onboarding/marcarTeste";
import { aplicarQuadro, dadosDoPasso, pularQuadro } from "@/app/actions/onboarding/montarQuadro";
import { sendOnboardingInvites } from "@/app/actions/onboarding/sendOnboardingInvites";
import {
  markNuvemshopConfigured,
  markWhatsappConfigured,
  skipNuvemshop,
  skipWhatsapp,
} from "@/app/actions/onboarding/skipWhatsapp";

/** Client de service role que só registra o que foi pedido e responde vazio-ok. */
function clienteFalso() {
  const consulta = (rotulo: string) => {
    mundo.efeitos.push(rotulo);
    const r = (): Promise<{ data: unknown; error: null }> => {
      if (rotulo === "from:organizations") {
        return Promise.resolve({ data: { onboarding_state: {}, onboarded_at: null }, error: null });
      }
      if (rotulo === "from:crm_pipelines") {
        return Promise.resolve({ data: { id: "p1", name: "Funil" }, error: null });
      }
      if (rotulo === "from:ai_agents") {
        return Promise.resolve({ data: { id: "ag1", published_version_id: "v1" }, error: null });
      }
      if (rotulo.startsWith("rpc:")) return Promise.resolve({ data: { ok: true }, error: null });
      return Promise.resolve({ data: [], error: null });
    };
    const b: Record<string, unknown> = {};
    for (const m of ["select", "update", "insert", "eq", "neq", "is", "order", "limit"]) {
      b[m] = () => b;
    }
    b.single = r;
    b.maybeSingle = r;
    // Sem `single`/`maybeSingle` o PostgREST devolve lista; a de funis é a dos "outros".
    const lista = (): Promise<{ data: unknown; error: null }> =>
      rotulo === "from:crm_pipelines" ? Promise.resolve({ data: [], error: null }) : r();
    b.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => lista().then(ok, no);
    return b;
  };
  return {
    from: (tabela: string) => consulta(`from:${tabela}`),
    rpc: (nome: string) => consulta(`rpc:${nome}`),
  } as never;
}

function form(campos: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}

const QUADRO = JSON.stringify({
  nome: "Atendimento",
  etapas: [
    { nome: "Novo", passo: "new" },
    { nome: "Conversando", passo: "qualifying" },
    { nome: "Fechado", passo: "won" },
    { nome: "Perdido", passo: "lost" },
  ],
});

/** Todas as actions do onboarding, com uma entrada válida para cada uma. */
const ACOES: Array<[string, () => Promise<unknown>]> = [
  ["acceptWelcome", () => acceptWelcome(form({ display_name: "Empresa QA", timezone: "America/Sao_Paulo" }))],
  ["salvarChaveDaIa", () => salvarChaveDaIa(form({ provider: "anthropic", api_key: "chave-ficticia-123456" }))],
  ["createDefaultAgent", () => createDefaultAgent(form({ name: "Atendente", regras_da_casa: "Regra fictícia" }))],
  ["skipAi", () => skipAi()],
  ["finishOnboarding", () => finishOnboarding()],
  ["marcarTesteFeito", () => marcarTesteFeito(true)],
  ["pularTeste", () => pularTeste()],
  ["aplicarQuadro", () => aplicarQuadro(form({ quadro: QUADRO }))],
  ["pularQuadro", () => pularQuadro()],
  // Lê o quadro e chama a IA com a chave da empresa: a empresa sai da sessão, nunca do argumento.
  ["dadosDoPasso", () => dadosDoPasso("Empresa QA")],
  [
    "sendOnboardingInvites",
    () => sendOnboardingInvites({ invitations: [{ email: "novo@qa.local", role: "admin" }] }),
  ],
  ["sendOnboardingInvites(skip)", () => sendOnboardingInvites({ invitations: [], skip: true })],
  ["skipWhatsapp", () => skipWhatsapp()],
  ["markWhatsappConfigured", () => markWhatsappConfigured("org_teste", "WORKING")],
  ["skipNuvemshop", () => skipNuvemshop()],
  ["markNuvemshopConfigured", () => markNuvemshopConfigured()],
];

/** Roda a action e devolve o desfecho: resultado, redirect ou o código da recusa lançada. */
async function desfecho(acao: () => Promise<unknown>): Promise<unknown> {
  try {
    return await acao();
  } catch (err) {
    if (err instanceof Error && err.message === "NEXT_REDIRECT") return "redirect";
    if (err && typeof err === "object" && "code" in err) return { lancou: (err as { code: string }).code };
    throw err;
  }
}

function recusou(r: unknown): boolean {
  if (r && typeof r === "object") {
    if ("lancou" in r) return true;
    if ("ok" in r && (r as { ok: boolean }).ok === false) return true;
  }
  return false;
}

beforeEach(() => {
  vi.clearAllMocks();
  mundo.papel = "admin";
  mundo.mfaEmDivida = false;
  mundo.efeitos = [];
  mundo.redirects = [];
});

describe("onboarding: só administrador grava a configuração da empresa", () => {
  for (const papel of ["viewer", "agent", "manager"]) {
    describe(`papel ${papel}`, () => {
      for (const [nome, acao] of ACOES) {
        it(`${nome} recusa antes de qualquer efeito`, async () => {
          mundo.papel = papel;
          const r = await desfecho(acao);
          expect(recusou(r), `desfecho: ${JSON.stringify(r)}`).toBe(true);
          expect(mundo.efeitos).toEqual([]);
          expect(mundo.redirects).toEqual([]);
          expect(audit).not.toHaveBeenCalled();
          expect(signInviteToken).not.toHaveBeenCalled();
          expect(sendEmail).not.toHaveBeenCalled();
          expect(guardarCredencial).not.toHaveBeenCalled();
          expect(publicarMemoriaDaOrg).not.toHaveBeenCalled();
        });
      }
    });
  }

  it("a recusa por papel diz o motivo, e não que a sessão expirou", async () => {
    mundo.papel = "agent";
    const r = await salvarChaveDaIa(form({ provider: "anthropic", api_key: "chave-ficticia-123456" }));
    expect(r).toEqual({ ok: false, erro: "Só um administrador da empresa pode fazer a configuração inicial." });
  });

  it("convite de outro administrador pedido por viewer devolve forbidden_role", async () => {
    mundo.papel = "viewer";
    const r = await sendOnboardingInvites({ invitations: [{ email: "novo@qa.local", role: "admin" }] });
    expect(r).toEqual({ ok: false, error: "forbidden_role" });
  });

  describe("admin com segundo fator não provado nesta sessão", () => {
    for (const [nome, acao] of ACOES) {
      it(`${nome} recusa`, async () => {
        mundo.mfaEmDivida = true;
        const r = await desfecho(acao);
        expect(recusou(r), `desfecho: ${JSON.stringify(r)}`).toBe(true);
        expect(mundo.efeitos).toEqual([]);
        expect(signInviteToken).not.toHaveBeenCalled();
      });
    }
  });

  describe("admin", () => {
    it("convida outro administrador", async () => {
      const r = await desfecho(() =>
        sendOnboardingInvites({ invitations: [{ email: "novo@qa.local", role: "admin" }] }),
      );
      expect(r).toBe("redirect");
      expect(signInviteToken).toHaveBeenCalledWith(
        expect.objectContaining({ organization_id: ORG, role: "admin", email: "novo@qa.local" }),
      );
      expect(sendEmail).toHaveBeenCalledTimes(1);
      // Lote 6: o convite do onboarding grava a sua linha, como o da tela de Equipe.
      expect(mundo.efeitos).toContain("from:team_invites");
    });

    it("aplica o quadro", async () => {
      const r = await desfecho(() => aplicarQuadro(form({ quadro: QUADRO })));
      expect(r).toBe("redirect");
      expect(mundo.efeitos).toContain("rpc:fn_aplicar_quadro_do_onboarding");
    });

    it("conclui o onboarding", async () => {
      const r = await desfecho(() => finishOnboarding());
      expect(r).toBe("redirect");
      expect(mundo.redirects).toEqual(["/app/inbox"]);
      expect(mundo.efeitos).toContain("from:organizations");
    });

    it("guarda a chave da IA", async () => {
      const r = await salvarChaveDaIa(form({ provider: "anthropic", api_key: "chave-ficticia-123456" }));
      expect(r).toMatchObject({ ok: true, final: "abcd" });
      expect(guardarCredencial).toHaveBeenCalledTimes(1);
    });
  });
});
