/**
 * AS AÇÕES DA TELA DE AGENTES COBRAM A PROVA DO SEGUNDO FATOR.
 *
 * Salvar rascunho, publicar, reverter, criar, pausar, despausar, arquivar,
 * renomear e duplicar gravam pelo cliente de serviço, e por isso a policy
 * restritiva de MFA do banco não as alcança. A régua é a de
 * `requireRole("admin")`: papel e, depois, `mfaEmDivida`. Quem tem fator e não
 * o provou nesta sessão recebe `mfa_required`, sem escrita nenhuma; o
 * acompanhamento somente leitura recebe `forbidden`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "fa430000-0000-4000-8000-0000000000a1";
const AGENTE = "fa430000-0000-4000-8000-0000000000a2";
const VERSAO = "fa430000-0000-4000-8000-0000000000a3";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: vi.fn(),
  resolveActiveOrg: vi.fn(async () => ({ orgId: ORG, name: "Org", role: "admin" })),
  mfaEmDivida: vi.fn(async () => true),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { loadAuthUser, mfaEmDivida } from "@/lib/auth/server";
import {
  archiveAgentAction,
  duplicateAgentAction,
  pauseAgentAction,
  renameAgentAction,
  unpauseAgentAction,
} from "@/app/app/ai/agents/_actions";
import {
  createMcpAgentAction,
  publishAgentAction,
  revertToVersionAction,
  saveAgentDraftAction,
} from "@/app/app/ai/agents/[id]/_actions";

const ACOES: Array<[string, () => Promise<{ ok: boolean; error?: string }>]> = [
  ["pausar", () => pauseAgentAction(AGENTE)],
  ["despausar", () => unpauseAgentAction(AGENTE)],
  ["arquivar", () => archiveAgentAction(AGENTE)],
  ["renomear", () => renameAgentAction(AGENTE, "Novo nome")],
  ["duplicar", () => duplicateAgentAction(AGENTE)],
  ["salvar rascunho", () => saveAgentDraftAction(AGENTE, { system_prompt: "x" })],
  ["publicar", () => publishAgentAction(AGENTE, VERSAO)],
  ["reverter", () => revertToVersionAction(AGENTE, VERSAO)],
  ["criar", () => createMcpAgentAction({ name: "Agente" } as never)],
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadAuthUser).mockResolvedValue({ id: "fa430000-0000-4000-8000-0000000000a4", email: "a@example.com" } as never);
  vi.mocked(mfaEmDivida).mockResolvedValue(true);
});

describe.each(ACOES)("ação de agente: %s", (_nome, chamar) => {
  it("sessão com fator e sem a prova: mfa_required, sem tocar no banco", async () => {
    const r = await chamar();
    expect(r).toMatchObject({ ok: false, error: "mfa_required" });
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("acompanhamento somente leitura não grava", async () => {
    vi.mocked(mfaEmDivida).mockResolvedValue(false);
    vi.mocked(loadAuthUser).mockResolvedValue({
      id: "fa430000-0000-4000-8000-0000000000a4",
      email: "a@example.com",
      support: { status: "active", access_mode: "readonly", organization_id: ORG },
    } as never);
    const r = await chamar();
    expect(r).toMatchObject({ ok: false, error: "forbidden" });
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
