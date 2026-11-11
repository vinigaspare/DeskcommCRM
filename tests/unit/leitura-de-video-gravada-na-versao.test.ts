/**
 * A LEITURA DE VÍDEO DO AGENTE SOBREVIVE A UMA VERSÃO NOVA.
 *
 * `ai_agent_versions.video_frames_enabled` (migration 0058) decide se o
 * `media-derive-worker` lê o vídeo que o cliente manda: ele só deriva vídeo da
 * organização quando alguma versão PUBLICADA tem a chave ligada.
 *
 * O defeito: nenhum caminho de gravação conhecia a coluna. O schema não a
 * aceitava, a rota e a server action não a escreviam, então TODA versão nova
 * nascia com o default do banco (`false`) — e publicar pela tela desligava o
 * vídeo que alguém tinha ligado à mão, sem aviso (medido em 02/11/2026: a v14
 * do agente comercial da Alfa foi publicada por script só para ligar a chave,
 * e a próxima edição pela tela a apagaria).
 *
 * A régua daqui:
 *   1. o valor que o corpo manda é o que fica gravado (POST, PATCH, tela);
 *   2. corpo SEM o campo herda o valor da versão anterior — integração por
 *      token que não conhece a chave não pode desligá-la;
 *   3. duplicar ou aplicar proposta (`versionPayloadFrom`) leva a chave junto.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "33333333-3333-4333-8333-333333333333";
const AGENTE = "44444444-4444-4444-8444-444444444444";
const CREDENCIAL = "11111111-1111-4111-8111-111111111111";
const CANAL = "22222222-2222-4222-8222-222222222222";
const USER = "55555555-5555-4555-8555-555555555555";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: vi.fn(async () => ({ id: USER, email: "u@example.com" })),
  resolveActiveOrg: vi.fn(async () => ({ orgId: ORG, name: "Org", role: "admin" })),
  // As ações de agente cobram a prova do segundo fator (régua de requireRole).
  mfaEmDivida: vi.fn(async () => false),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({
  requireSupportWrite: vi.fn(async () => null),
  supportWriteError: vi.fn(() => null),
}));
vi.mock("@/lib/ai/agents/escopo", () => ({
  validarEscopoDaVersao: vi.fn(async () => ({ ok: true })),
  mensagemDoEscopo: () => "Escopo inválido.",
  codigoDoEscopo: () => "validation_failed",
}));
// O que este arquivo prova é a gravação, não o auth: quem prova sessão/Bearer é
// `tests/unit/configuracao-do-agente-por-token-aceita-e-recusa.test.ts`.
vi.mock("@/lib/api/auth-dual", () => ({
  resolveAuthDual: vi.fn(async () => ({
    ok: true,
    organizationId: ORG,
    actor: { type: "user", id: USER },
    supabase: {},
    idioma: "pt-BR",
    via: "session",
  })),
  tetoDeEscritaDoToken: vi.fn(async () => null),
}));

import { saveAgentDraftAction } from "@/app/app/ai/agents/[id]/_actions";
import { POST } from "@/app/api/v1/ai/agents/[id]/versions/route";
import { PATCH } from "@/app/api/v1/ai/agents/[id]/versions/[vid]/route";
import { versionPayloadFrom } from "@/lib/ai/agents/duplicate";
import { versionCreateSchema, versionPatchSchema } from "@/lib/ai/agents/validation";
import { createAdminClient } from "@/lib/supabase/admin";

// ---------------------------------------------------------------------------
// Dublê: tabela de versões em memória — o que se mede é a LINHA gravada.
// ---------------------------------------------------------------------------

type Linha = Record<string, unknown>;

function versao(n: number, status: string, video: boolean): Linha {
  return {
    id: `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`,
    organization_id: ORG,
    agent_id: AGENTE,
    version_number: n,
    status,
    system_prompt: `prompt da v${n}`,
    video_frames_enabled: video,
    followup: { enabled: false, flow_pointer_ids: [] },
  };
}

function adminDuble(versoes: Linha[], publishedVersionId: string | null) {
  const agente = {
    id: AGENTE,
    organization_id: ORG,
    kind: "mcp_agent",
    archived_at: null,
    name: "Comercial",
    description: null,
    priority: 0,
    published_version_id: publishedVersionId,
  };
  const consulta = (fonte: () => Linha[]) => {
    const filtros: Array<[string, unknown]> = [];
    let desc = false;
    let lim = Number.POSITIVE_INFINITY;
    const linhas = () =>
      fonte()
        .filter((l) => filtros.every(([c, v]) => l[c] === v))
        .sort((a, b) =>
          desc
            ? (b.version_number as number) - (a.version_number as number)
            : (a.version_number as number) - (b.version_number as number),
        )
        .slice(0, lim);
    const q: Record<string, unknown> = {
      eq: (c: string, v: unknown) => {
        filtros.push([c, v]);
        return q;
      },
      order: (_c: string, o?: { ascending?: boolean }) => {
        desc = o?.ascending === false;
        return q;
      },
      limit: (n: number) => {
        lim = n;
        return q;
      },
      maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
      single: async () => ({ data: linhas()[0] ?? null, error: null }),
      then: (r: (v: { data: Linha[]; error: null }) => unknown) => r({ data: linhas(), error: null }),
    };
    return q;
  };

  return {
    from(tabela: string) {
      if (tabela === "ai_agents") {
        return { select: () => consulta(() => [agente]) };
      }
      return {
        select: () => consulta(() => versoes),
        update: (payload: Linha) => {
          // `.update(p).eq(...).eq(...).select(...).single()`: aplica no fim,
          // com todos os filtros — é a linha que o banco teria escrito.
          const filtros: Array<[string, unknown]> = [];
          const aplicar = async () => {
            const alvo = versoes.filter((l) => filtros.every(([c, v]) => l[c] === v));
            for (const l of alvo) Object.assign(l, payload);
            return { data: alvo[0] ?? null, error: alvo[0] ? null : { message: "sem linha" } };
          };
          const u: Record<string, unknown> = {
            eq: (c: string, v: unknown) => {
              filtros.push([c, v]);
              return u;
            },
            select: () => u,
            single: aplicar,
            maybeSingle: aplicar,
          };
          return u;
        },
        insert: (payload: Linha) => {
          const nova = {
            id: `${String(payload.version_number).padStart(8, "0")}-0000-4000-8000-000000000000`,
            ...payload,
          };
          versoes.push(nova);
          return { select: () => ({ single: async () => ({ data: nova, error: null }) }) };
        },
      };
    },
  };
}

const PAYLOAD = {
  system_prompt: "Você é o comercial. Atenda com educação.",
  provider: "anthropic" as const,
  model: "claude-sonnet-4-6",
  credential_id: CREDENCIAL,
  channel_session_id: CANAL,
};

const ultima = (versoes: Linha[]) =>
  versoes.reduce((a, b) => ((b.version_number as number) > (a.version_number as number) ? b : a));

function postar(corpo: unknown) {
  const req = new NextRequest(`http://localhost/api/v1/ai/agents/${AGENTE}/versions`, {
    method: "POST",
    body: JSON.stringify(corpo),
    headers: { "content-type": "application/json" },
  });
  return POST(req, { params: Promise.resolve({ id: AGENTE }) });
}

beforeEach(() => vi.clearAllMocks());

describe("o schema não inventa valor para a chave de vídeo", () => {
  it("ausente continua ausente (é o que permite herdar)", () => {
    const parsed = versionCreateSchema.parse(PAYLOAD);
    expect(parsed.video_frames_enabled).toBeUndefined();
  });

  it("aceita os dois valores, na criação e no PATCH", () => {
    expect(versionCreateSchema.parse({ ...PAYLOAD, video_frames_enabled: true }).video_frames_enabled).toBe(true);
    expect(versionPatchSchema.parse({ video_frames_enabled: false })).toEqual({ video_frames_enabled: false });
  });
});

describe("POST /api/v1/ai/agents/:id/versions", () => {
  it("grava o valor que o corpo manda", async () => {
    const versoes = [versao(1, "published", false)];
    vi.mocked(createAdminClient).mockReturnValue(adminDuble(versoes, versoes[0]!.id as string) as never);

    const res = await postar({ ...PAYLOAD, video_frames_enabled: true });

    expect(res.status).toBe(201);
    expect(ultima(versoes)).toMatchObject({ version_number: 2, video_frames_enabled: true });
  });

  it("corpo sem o campo herda o da versão anterior, em vez de desligar", async () => {
    const versoes = [versao(1, "superseded", false), versao(2, "published", true)];
    vi.mocked(createAdminClient).mockReturnValue(adminDuble(versoes, versoes[1]!.id as string) as never);

    const res = await postar(PAYLOAD);

    expect(res.status).toBe(201);
    expect(ultima(versoes)).toMatchObject({ version_number: 3, video_frames_enabled: true });
  });

  it("agente sem versão nenhuma nasce desligado, como a coluna", async () => {
    const versoes: Linha[] = [];
    vi.mocked(createAdminClient).mockReturnValue(adminDuble(versoes, null) as never);

    const res = await postar(PAYLOAD);

    expect(res.status).toBe(201);
    expect(ultima(versoes)).toMatchObject({ version_number: 1, video_frames_enabled: false });
  });
});

describe("PATCH /api/v1/ai/agents/:id/versions/:vid", () => {
  it("grava a chave no rascunho", async () => {
    const rascunho = versao(2, "draft", false);
    const versoes = [versao(1, "published", false), rascunho];
    vi.mocked(createAdminClient).mockReturnValue(adminDuble(versoes, versoes[0]!.id as string) as never);

    const req = new NextRequest(`http://localhost/api/v1/ai/agents/${AGENTE}/versions/${rascunho.id}`, {
      method: "PATCH",
      body: JSON.stringify({ video_frames_enabled: true }),
      headers: { "content-type": "application/json" },
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: AGENTE, vid: rascunho.id as string }) });

    expect(res.status).toBe(200);
    expect(rascunho.video_frames_enabled).toBe(true);
  });
});

describe("saveAgentDraftAction (o botão Salvar rascunho da tela)", () => {
  it("grava o valor que a tela manda numa versão nova", async () => {
    const versoes = [versao(1, "published", false)];
    vi.mocked(createAdminClient).mockReturnValue(adminDuble(versoes, versoes[0]!.id as string) as never);

    const res = await saveAgentDraftAction(AGENTE, { ...PAYLOAD, video_frames_enabled: true });

    expect(res.ok, JSON.stringify(res)).toBe(true);
    expect(ultima(versoes)).toMatchObject({ version_number: 2, status: "draft", video_frames_enabled: true });
  });

  it("payload sem o campo herda o da publicada (o caso da v14 da Alfa)", async () => {
    const versoes = [versao(13, "superseded", false), versao(14, "published", true)];
    vi.mocked(createAdminClient).mockReturnValue(adminDuble(versoes, versoes[1]!.id as string) as never);

    const res = await saveAgentDraftAction(AGENTE, PAYLOAD);

    expect(res.ok, JSON.stringify(res)).toBe(true);
    expect(ultima(versoes)).toMatchObject({ version_number: 15, video_frames_enabled: true });
  });

  it("desligar pela tela desliga de verdade", async () => {
    const versoes = [versao(14, "published", true)];
    vi.mocked(createAdminClient).mockReturnValue(adminDuble(versoes, versoes[0]!.id as string) as never);

    const res = await saveAgentDraftAction(AGENTE, { ...PAYLOAD, video_frames_enabled: false });

    expect(res.ok, JSON.stringify(res)).toBe(true);
    expect(ultima(versoes)).toMatchObject({ version_number: 15, video_frames_enabled: false });
  });
});

describe("duplicar e aplicar proposta levam a chave junto", () => {
  it("versionPayloadFrom copia video_frames_enabled", () => {
    expect(versionPayloadFrom(versao(3, "published", true))).toHaveProperty("video_frames_enabled", true);
    expect(versionPayloadFrom(versao(3, "published", false))).toHaveProperty("video_frames_enabled", false);
  });
});
