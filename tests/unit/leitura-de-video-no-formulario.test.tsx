/**
 * A CHAVE DE LEITURA DE VÍDEO NA TELA DO AGENTE.
 *
 * `video_frames_enabled` não tinha porta: só se ligava por script, e cada
 * publicação pela tela devolvia a coluna ao default (`false`). O par desta
 * prova mora em `leitura-de-video-gravada-na-versao.test.ts` (o servidor grava
 * e herda); aqui é a tela: a chave aparece com o valor da versão aberta, e o
 * que a pessoa escolhe viaja no payload de `saveAgentDraftAction`.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ORG = "33333333-3333-4333-8333-333333333333";
const AGENTE = "44444444-4444-4444-8444-444444444444";
const CREDENCIAL = "11111111-1111-4111-8111-111111111111";
const CANAL = "22222222-2222-4222-8222-222222222222";

const CREDENCIAIS = [
  { id: CREDENCIAL, provider: "anthropic", label: "chave da casa", is_active: true },
];

const acoes = vi.hoisted(() => ({ salvar: vi.fn(), publicar: vi.fn(), criar: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => `/app/ai/agents/${AGENTE}`,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock("@/app/app/ai/agents/[id]/_actions", () => ({
  saveAgentDraftAction: acoes.salvar,
  publishAgentAction: acoes.publicar,
  createMcpAgentAction: acoes.criar,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: vi.fn(async () => ({ id: "user-1", email: "u@example.com" })),
  resolveActiveOrg: vi.fn(async () => ({ orgId: ORG, name: "Org", role: "admin" })),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/ai/agents/escopo", () => ({
  validarEscopoDaVersao: vi.fn(async () => ({ ok: true })),
  mensagemDoEscopo: () => "Escopo inválido.",
  codigoDoEscopo: () => "validation_failed",
}));

import { AgentForm } from "@/app/app/ai/agents/[id]/_components/AgentForm";

const AGENTE_ROW = {
  id: AGENTE,
  organization_id: ORG,
  name: "Recepção",
  description: "atende quem chega",
  priority: 3,
  model: "claude-sonnet-5",
  system_prompt: "x",
  is_active: true,
  is_default: false,
  config: {},
  guardrails: [],
  active_kb_version_id: null,
  kind: "mcp_agent",
  published_version_id: "v1",
  archived_at: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const VERSAO = {
  id: "v1",
  organization_id: ORG,
  agent_id: AGENTE,
  version_number: 1,
  status: "published",
  system_prompt: "Você é a recepção da clínica. Atenda com educação.",
  provider: "anthropic",
  model: "claude-sonnet-5",
  credential_id: CREDENCIAL,
  tool_ids: [],
  channel_session_id: CANAL,
  max_steps: 10,
  token_budget: 50000,
  cost_budget_cents: 50,
  history_message_window: 20,
  history_token_window: 8000,
  handoff_keywords: [],
  handoff_tool_enabled: true,
  handoff_legal_enabled: true,
  cases_enabled: false,
  split_messages: false,
  split_max_chars: 600,
  followup: { enabled: false, flow_pointer_ids: [] },
  operator_enabled: false,
  operator_model: null,
  operator_tool_ids: [],
  pipeline_ids: [],
  knowledge_source_ids: [],
  trigger_config: null,
  published_at: "2026-01-01T00:00:00Z",
  superseded_at: null,
  created_at: "2026-01-01T00:00:00Z",
  created_by: null,
};

function abrirEditor(versao: Record<string, unknown> = VERSAO) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AgentForm
        mode="edit"
        agent={AGENTE_ROW as never}
        credentials={CREDENCIAIS as never}
        channelSessions={[{ id: CANAL, label: "WhatsApp da clínica", status: "WORKING" }] as never}
        draft={null}
        published={versao as never}
        base={versao as never}
        draftObsoleto={null}
      />
    </QueryClientProvider>,
  );
  const interruptor = (id: string) => {
    const el = document.querySelector(`#${id}`);
    if (!el) throw new Error(`interruptor #${id} não existe na tela`);
    return el as HTMLButtonElement;
  };
  return { interruptor };
}

async function salvarRascunho() {
  acoes.salvar.mockClear();
  acoes.salvar.mockResolvedValue({ ok: true, data: { version_id: "v2", version_number: 2 } });
  fireEvent.click(screen.getByRole("button", { name: /salvar rascunho/i }));
  await vi.waitFor(() => expect(acoes.salvar).toHaveBeenCalled());
  // saveAgentDraftAction(agentId, toVersionPayload, cadastro) — a CHAVE vai no 2º.
  return acoes.salvar.mock.calls[0]?.[1] as Record<string, unknown> | undefined;
}

describe("a chave de leitura de vídeo no editor do agente", () => {
  it("aparece desligada numa versão sem a chave", () => {
    const { interruptor } = abrirEditor();
    expect(interruptor("video_frames_enabled")).not.toBeChecked();
    expect(screen.getByText("Deixar o agente assistir aos vídeos que o cliente manda")).toBeInTheDocument();
  });

  it("mostra LIGADA quando a versão aberta tem a chave ligada", () => {
    const { interruptor } = abrirEditor({ ...VERSAO, video_frames_enabled: true });
    expect(interruptor("video_frames_enabled")).toBeChecked();
  });

  it("editar OUTRA coisa e salvar leva o valor da versão aberta (não desliga sozinho)", async () => {
    const { interruptor } = abrirEditor({ ...VERSAO, video_frames_enabled: true });
    fireEvent.click(interruptor("cases_enabled"));
    const payload = await salvarRascunho();
    expect(payload).toHaveProperty("video_frames_enabled", true);
  });

  it("ligar e salvar: o valor novo viaja no payload da versão", async () => {
    const { interruptor } = abrirEditor();
    fireEvent.click(interruptor("video_frames_enabled"));
    expect(interruptor("video_frames_enabled")).toBeChecked();
    const payload = await salvarRascunho();
    expect(payload, "o envio não levou a chave — a tela muda e o banco não").toHaveProperty(
      "video_frames_enabled",
      true,
    );
  });

  it("os três textos têm espanhol no dicionário e inglês e turco nos catálogos", () => {
    const textos = [
      "Vídeos do cliente",
      "Deixar o agente assistir aos vídeos que o cliente manda",
      "O agente ouve o áudio e olha algumas cenas antes de responder. Cada vídeo gasta uma transcrição e algumas leituras de imagem na chave de IA da empresa.",
    ];
    const dicionario = readFileSync(join(process.cwd(), "lib/i18n/dicionario.ts"), "utf8");
    const catalogo = (idioma: string) =>
      JSON.parse(readFileSync(join(process.cwd(), `lib/i18n/traducoes/${idioma}.json`), "utf8")) as Record<
        string,
        string
      >;
    const en = catalogo("en");
    const tr = catalogo("tr");
    for (const texto of textos) {
      expect(dicionario.includes(`${JSON.stringify(texto)}: {"es": "`), `sem espanhol: ${texto}`).toBe(true);
      expect(en[texto], `sem inglês: ${texto}`).toBeTruthy();
      expect(tr[texto], `sem turco: ${texto}`).toBeTruthy();
    }
  });
});
