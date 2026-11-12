/**
 * O acompanhamento das ligações da IA na ElevenLabs: atendida vira
 * `connected`; terminada é concluída uma vez só, com transcrição, créditos,
 * resultado coletado e a mesma conclusão da ponte própria.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fakes = vi.hoisted(() => ({
  conclusoes: [] as unknown[],
  usos: [] as unknown[],
}));

vi.mock("./config", () => ({ lerConfigDaElevenLabs: async () => ({ chave: "k", agenteId: "a", numeroId: "n", ramal: {} }) }));
vi.mock("@/lib/voice/ligacao-ia/concluir", () => ({
  concluirLigacaoDaIa: async (_admin: unknown, entrada: unknown, deps: { resumir: () => Promise<unknown> }) => {
    fakes.conclusoes.push({ entrada, resumo: await deps.resumir() });
    return null;
  },
}));
vi.mock("@/lib/ai/usage/registrar-chamada", () => ({ registrarChamadaDeIa: async (_a: unknown, c: unknown) => void fakes.usos.push(c) }));

import { acompanharLigacoesDaElevenLabs } from "./acompanhar";

type Linha = Record<string, unknown>;

/** Supabase de mentira: select com eq/in/not/order/limit; update com eq/neq/select/maybeSingle. */
function bancoFalso(linhas: Linha[]) {
  return {
    from: () => {
      const filtros: Array<(l: Linha) => boolean> = [];
      let patch: Linha | null = null;
      const executar = () => {
        const alvo = linhas.filter((l) => filtros.every((f) => f(l)));
        if (patch) for (const l of alvo) Object.assign(l, patch);
        return alvo;
      };
      const q: Record<string, unknown> = {
        select: () => q,
        update: (p: Linha) => {
          patch = p;
          return q;
        },
        eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
        neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), q),
        in: (c: string, vs: unknown[]) => (filtros.push((l) => vs.includes(l[c])), q),
        not: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: executar()[0] ?? null, error: null }),
        then: (ok: (r: unknown) => void) => ok({ data: executar(), error: null }),
      };
      return q;
    },
  } as never;
}

function conversa(status: string, extra: Record<string, unknown> = {}) {
  return new Response(
    JSON.stringify({
      status,
      transcript: [
        { role: "user", message: "Alô?", time_in_call_secs: 1 },
        { role: "agent", message: "Oi, Renan!", time_in_call_secs: 2 },
      ],
      metadata: { call_duration_secs: 40, cost: 300 },
      analysis: { transcript_summary: "Renan não quis marcar.", data_collection_results: { resultado: { value: "sem_interesse" } } },
      ...extra,
    }),
    { status: 200 },
  );
}

const AGORA = new Date("2026-11-11T20:05:00Z");
const linhaBase = (status = "ringing"): Linha => ({
  id: "lig1",
  organization_id: "org1",
  lead_id: "lead1",
  contact_id: "c1",
  ai_agent_id: "ag1",
  provider: "sip",
  handled_by: "ai",
  status,
  answered_at: null,
  metadata: { ligacao_ia: { motivo: "qualificar" }, elevenlabs: { conversa_id: "conv_1", pedida_em: "2026-11-11T20:00:00Z" } },
});

describe("acompanhar as ligações na ElevenLabs", () => {
  beforeEach(() => {
    fakes.conclusoes = [];
    fakes.usos = [];
  });

  it("conversa em andamento: a linha vira connected e nada é concluído", async () => {
    const linhas = [linhaBase()];
    const r = await acompanharLigacoesDaElevenLabs(bancoFalso(linhas), { agora: AGORA, fetch: (async () => conversa("in-progress")) as never });
    expect(r).toMatchObject({ lidas: 1, atendidas: 1, concluidas: 0 });
    expect(linhas[0]!.status).toBe("connected");
    expect(fakes.conclusoes).toHaveLength(0);
  });

  it("conversa terminada: grava transcrição e créditos, conclui com o resultado coletado e o resumo, uma vez só", async () => {
    const linhas = [linhaBase("connected")];
    const f = (async () => conversa("done")) as never;
    const r = await acompanharLigacoesDaElevenLabs(bancoFalso(linhas), { agora: AGORA, fetch: f });
    expect(r).toMatchObject({ concluidas: 1 });
    const l = linhas[0]!;
    expect(l.status).toBe("ended");
    expect(l.end_reason).toBe("user_ended");
    expect(l.duration_ms).toBe(40_000);
    expect(l.transcript).toEqual([
      { speaker: "customer", text: "Alô?", ts: "2026-11-11T20:00:01.000Z" },
      { speaker: "agent", text: "Oi, Renan!", ts: "2026-11-11T20:00:02.000Z" },
    ]);
    expect((l.metadata as { elevenlabs: { creditos: number } }).elevenlabs.creditos).toBe(300);
    expect(fakes.conclusoes).toEqual([
      {
        entrada: expect.objectContaining({ atendeu: true, registroDaIa: { resultado: "sem_interesse" }, duracaoMs: 40_000 }),
        resumo: { resumo: "Renan não quis marcar.", resultado: "sem_interesse" },
      },
    ]);
    expect(fakes.usos).toEqual([expect.objectContaining({ provider: "elevenlabs", purpose: "voz_ao_vivo", cost_cents: null })]);

    // A rodada seguinte não acha mais a linha: não conclui de novo.
    await acompanharLigacoesDaElevenLabs(bancoFalso(linhas), { agora: AGORA, fetch: f });
    expect(fakes.conclusoes).toHaveLength(1);
  });

  it("o resumo coletado em português vence o resumo da ElevenLabs", async () => {
    const linhas = [linhaBase("connected")];
    await acompanharLigacoesDaElevenLabs(bancoFalso(linhas), {
      agora: AGORA,
      fetch: (async () =>
        conversa("done", {
          analysis: {
            transcript_summary: "The agent called Renan.",
            data_collection_results: { resultado: { value: "outro" }, resumo: { value: "O filtro do celular atendeu e a pessoa não chegou a falar." } },
          },
        })) as never,
    });
    expect(fakes.conclusoes).toEqual([
      expect.objectContaining({ resumo: { resumo: "O filtro do celular atendeu e a pessoa não chegou a falar.", resultado: "outro" } }),
    ]);
  });

  it("caixa postal conta como não atendida, pela ferramenta ou pela fala da gravação", async () => {
    for (const extra of [
      { transcript: [{ role: "agent", message: "Oi!", time_in_call_secs: 1, tool_calls: [{ tool_name: "voicemail_detection" }] }] },
      { transcript: [{ role: "user", message: "Deixe sua mensagem após o sinal.", time_in_call_secs: 1 }] },
    ]) {
      fakes.conclusoes = [];
      const linhas = [linhaBase()];
      await acompanharLigacoesDaElevenLabs(bancoFalso(linhas), { agora: AGORA, fetch: (async () => conversa("done", extra)) as never });
      expect(linhas[0]!.end_reason).toBe("voicemail");
      expect(fakes.conclusoes).toEqual([{ entrada: expect.objectContaining({ atendeu: false }), resumo: expect.anything() }]);
    }
  });

  it("ninguém falou: termina como não atendida", async () => {
    const linhas = [linhaBase()];
    await acompanharLigacoesDaElevenLabs(bancoFalso(linhas), {
      agora: AGORA,
      fetch: (async () => conversa("done", { transcript: [{ role: "agent", message: "Alô?", time_in_call_secs: 1 }] })) as never,
    });
    expect(linhas[0]!.end_reason).toBe("no_answer");
    expect(fakes.conclusoes).toEqual([{ entrada: expect.objectContaining({ atendeu: false }), resumo: expect.anything() }]);
  });

  it("conversa presa por mais de 30 minutos é encerrada como timeout", async () => {
    const linhas = [linhaBase()];
    const r = await acompanharLigacoesDaElevenLabs(bancoFalso(linhas), {
      agora: new Date("2026-11-11T20:31:00Z"),
      fetch: (async () => conversa("in-progress")) as never,
    });
    expect(r.falharam).toBe(1);
    expect(linhas[0]!.end_reason).toBe("timeout");
  });
});
