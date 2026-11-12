import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A CONFERÊNCIA ANTES DO ENVIO, pelo caminho do tick.
 *
 * O texto da abordagem fria é gerado no envio, e parte do que o modelo leu foi
 * escrita por terceiros. Quando a saída cita endereço web fora do que a empresa
 * configurou e do site do candidato, nada sai pelo canal: o candidato vai para
 * "falhou" com o motivo, e a campanha não é pausada. Mesmo arranjo de
 * `prospeccao-bolhas-com-guarda-real.test.ts`.
 */
const id = "10000000-0000-4000-8000-000000000001";
const CONVERSA = id;

/** O estado que a guarda lê — e que o envio da bolha anterior altera. */
const estado = {
  conversation: {
    status: "open",
    last_inbound_at: null as string | null,
    last_outbound_at: null as string | null,
    assigned_to_user_id: null as string | null,
    bot_silenced_until: null as string | null,
  },
};

/** O que de fato saiu pelo canal, na ordem. */
const envios: string[] = [];
/** Quantas vezes o dublê do handler rodou a guarda de primeiro contato. */
const guardasNaEntrada = { chamadas: 0 };
/** Todo SQL que o caminho pediu — é onde se vê a campanha sendo pausada. */
const sqls: string[] = [];

const mocks = vi.hoisted(() => ({
  generate: vi.fn(),
  audit: vi.fn(),
  boundary: vi.fn(),
  preflight: vi.fn(),
  authorize: vi.fn(),
  knobs: vi.fn(),
  open: vi.fn(),
  paradas: vi.fn(),
  prepare: vi.fn(),
}));

vi.mock("@/app/api/v1/messages/_handler", async () => {
  // A guarda REAL, importada de propósito: o dublê do handler a chama como o
  // handler de verdade chama (`_handler.ts:437`).
  const { assertProspectingDelivery } = await vi.importActual<
    typeof import("@/lib/prospecting/guard")
  >("@/lib/prospecting/guard");
  return {
    sendMessageHandler: async (
      _supabase: unknown,
      ctx: { prospectingDelivery?: unknown },
      input: { body: string },
    ) => {
      if (ctx.prospectingDelivery) {
        guardasNaEntrada.chamadas++;
        await assertProspectingDelivery(clienteDoSupa() as never, ctx.prospectingDelivery as never);
      }
      envios.push(input.body);
      // `_handler.ts` (~1337): DEPOIS de enviar, o handler grava o carimbo da
      // saída na conversa. É este carimbo que a guarda cheia lê como "contato já
      // atendido" na bolha seguinte.
      estado.conversation.last_outbound_at = new Date().toISOString();
      return { status: "sent", id: `balao-${envios.length}` };
    },
  };
});
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/agent-engine/agent/abordagem-de-formulario", () => ({
  gerarAbordagemDeFormulario: mocks.generate,
}));
vi.mock("@/lib/agent-engine/edge/llm/credentials", () => ({ llmEdgeConfigFromEnv: () => ({}) }));
vi.mock("@/lib/atendimento/origem", () => ({
  assertServiceBoundarySupabase: mocks.boundary,
  beginServiceAtOrigin: vi.fn(),
}));
vi.mock("@/lib/atendimento/fronteira", () => ({ parseServiceBoundary: (x: unknown) => x }));
vi.mock("@/lib/ai/elegibilidade/autorizacao", () => ({ autorizarContatoParaIA: mocks.authorize }));
vi.mock("@/lib/ai/elegibilidade/consulta-pre-go-live", () => ({
  decidirPreGoLiveDoCanalViaSupabase: mocks.preflight,
}));
vi.mock("@/lib/agent-engine/pacing/store", () => ({
  loadChannelKnobs: mocks.knobs,
  loadPacingState: vi.fn().mockResolvedValue({ sentToday: 0 }),
  recordSend: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/agent-engine/pacing/engine", () => ({
  janelaDeEnvioAberta: mocks.open,
  // O PORTÃO PRÓPRIO DA PROSPECÇÃO (dias + horas, 0642) chegou com a main, e o
  // worker o consulta ANTES de qualquer envio: sem estas duas chaves o dublê não
  // tem a função, o tick morre com "not a function" e NENHUMA bolha sai — o caso
  // ficaria vermelho por um buraco do dublê, não pelo defeito que ele mede.
  janelaDeProspeccaoAberta: () => true,
  proximaAberturaDaProspeccao: () => new Date(Date.now() + 3600000),
  decidePacing: () => ({ allow: true, waitMs: 0 }),
  proximaAberturaDaJanela: () => new Date(Date.now() + 3600000),
  warmupCapFor: (
    _idade: number,
    degraus: Array<{ minAgeDays: number; cap: number | null }>,
  ) => {
    let cap: number | null = degraus[0]?.cap ?? null;
    for (const d of degraus) if (_idade >= d.minAgeDays) cap = d.cap;
    return cap;
  },
}));
vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/organizacao/operante", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/organizacao/operante")>()),
  idsDeOrgsParadas: mocks.paradas,
}));
vi.mock("@/lib/prospecting/store", () => ({
  withProspectingLock: vi.fn(),
  synchronizeSearch: vi.fn(),
  validateConfig: vi.fn().mockResolvedValue(undefined),
  prepararCandidatoNoEnvio: mocks.prepare,
}));

import { withProspectingLock } from "@/lib/prospecting/store";
import type { Campaign } from "@/lib/prospecting/store";
import { tickProspecting } from "@/lib/prospecting/worker";

/**
 * O cliente Supabase que a guarda REAL enxerga. Cadeia tolerante: a guarda usa
 * `.from(...).select(...).eq(...).eq(...).maybeSingle()`, e o valor devolvido é o
 * ESTADO VIVO — a conversa com `last_outbound_at` preenchido pelo envio anterior.
 */
function clienteDoSupa() {
  const linhas: Record<string, unknown> = {
    prospecting_candidates: {
      campaign_id: id,
      contact_id: id,
      status: "sending",
      conversation_id: CONVERSA,
    },
    prospecting_campaigns: { status: "running" },
    contacts: {
      is_blocked: false,
      force_human: false,
      is_anonymized: false,
      source: "prospecting",
      consent: { legitimate_interest: { ref: "LIA-example" } },
    },
  };
  return {
    from(table: string) {
      const consulta = {
        select: () => consulta,
        eq: () => consulta,
        maybeSingle: async () => ({
          data: table === "conversations" ? estado.conversation : (linhas[table] ?? null),
          error: null,
        }),
      };
      return consulta;
    },
  };
}

const campaign = {
  id,
  organization_id: id,
  next_send_at: new Date(0),
  config: {
    agent_id: id,
    channel_session_id: id,
    pipeline_id: id,
    stage_id: id,
    qualified_stage_id: "10000000-0000-4000-8000-000000000002",
    instruction: "Oferta definida pelo operador",
    qualification: "Necessidade confirmada pela pessoa",
    daily_limit: 10,
    interval_minutes: 15,
    legal_basis_ref: "LIA-example",
  },
} as Campaign;

const candidate = {
  id: "candidate",
  contact_id: id,
  conversation_id: CONVERSA,
  message_id: "stable-message",
  phone: "+551****0000",
  service_boundary: { conversation_id: CONVERSA },
  data: { name: "Example", socials: [] },
};

const textoDoModelo =
  "Olá! Somos a Acme e ajudamos lojas como a de vocês a vender mais.\n\n" +
  "Queria entender como vocês atendem hoje.";

/** O banco do tick e do envio. Toda query entra em `sqls`, com os params. */
function banco() {
  return {
    query: vi.fn(async (sql: string, _params?: unknown[]) => {
      sqls.push(sql);
      if (sql.startsWith("select * from prospecting_campaigns where organization_id=$1 and status='running'"))
        return { rows: [campaign] };
      if (sql.startsWith("select daily_message_limit")) return { rows: [{ daily_message_limit: 50 }] };
      if (sql.includes("count(*) filter"))
        return { rows: [{ campaign: 0, total: 0, retry_at: null, last_attempt: null }] };
      if (sql.startsWith("select * from prospecting_candidates")) return { rows: [candidate] };
      if (sql.startsWith("select locale from organizations")) return { rows: [{ locale: "pt-BR" }] };
      if (/^select (a\.)?published_version_id/.test(sql))
        // O "Estilo de resposta" LIGADO, com teto baixo o bastante para fatiar.
        return {
          rows: [
            {
              published_version_id: id,
              operation_revision: 1,
              split_messages: true,
              split_max_chars: 60,
            },
          ],
        };
      return { rows: [] };
    }),
  };
}

/** Roda o TICK inteiro: é nele que "pausar a campanha" deixa rastro no SQL. */
async function rodarOTick() {
  const db = banco();
  (withProspectingLock as unknown as ReturnType<typeof vi.fn>).mockImplementation(
    async (_pool: unknown, _org: unknown, fn: (d: unknown) => Promise<unknown>) => fn(db),
  );
  const pool = { query: vi.fn(async () => ({ rows: [{ organization_id: id }] })) };
  await tickProspecting(pool as never, clienteDoSupa() as never);
  return db;
}

beforeEach(() => {
  vi.clearAllMocks();
  estado.conversation = {
    status: "open",
    last_inbound_at: null,
    last_outbound_at: null,
    assigned_to_user_id: null,
    bot_silenced_until: null,
  };
  envios.length = 0;
  sqls.length = 0;
  guardasNaEntrada.chamadas = 0;
  mocks.knobs.mockResolvedValue({ knobs: {} });
  mocks.open.mockReturnValue(true);
  mocks.preflight.mockResolvedValue({ permite: true });
  mocks.boundary.mockResolvedValue(undefined);
  mocks.authorize.mockResolvedValue({ ok: true });
  mocks.paradas.mockResolvedValue([]);
  mocks.generate.mockResolvedValue({ ok: true, texto: textoDoModelo });
});

describe("a conferência da abordagem fria antes do envio", () => {
  it("texto com endereço web de fora: nada sai, o candidato falha com o motivo e a campanha segue", async () => {
    mocks.generate.mockResolvedValue({
      ok: true,
      texto: "Oi! Somos a Acme. Pegue seu cupom em https://cupom-relampago.example.net/agora.",
      promptDoAgente: "Você é o assistente da Acme.",
    });
    const db = await rodarOTick();

    expect(envios).toEqual([]);
    const falhou = db.query.mock.calls.find(([q]) =>
      String(q).startsWith("update prospecting_candidates set status='failed',error=$3,updated_at=now() where organization_id=$1 and id=$2"),
    );
    expect(String(falhou?.[1]?.[2])).toMatch(/não passou na conferência: .*endereço web/);
    const pausou = db.query.mock.calls.find(([q]) =>
      String(q).includes("update prospecting_campaigns set status='paused'"),
    );
    expect(pausou ?? null, "a campanha foi pausada por um candidato").toBeNull();
  });

  it("controle: o mesmo caminho com texto limpo envia", async () => {
    await rodarOTick();
    expect(envios.length).toBeGreaterThan(0);
  });
});
