/**
 * A rodada das campanhas de ligação da IA: nunca mais ligações em andamento
 * que o limite, quem não atendeu volta depois do intervalo até o máximo de
 * tentativas, recusa do limite do dia espera, e a campanha conclui sozinha.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fakes = vi.hoisted(() => ({ pedidos: [] as string[], recusar: new Set<string>() }));

vi.mock("@/lib/voice/ligacao-ia/pedir", () => ({
  pedirLigacaoDaIa: async (_admin: unknown, p: { leadId: string; pedidaPor: { tipo: string } }) => {
    fakes.pedidos.push(p.leadId);
    if (fakes.recusar.has(p.leadId)) return { ok: false, motivo: "limite_do_dia", mensagem: "" };
    return { ok: true, ligacaoId: `lig-${p.leadId}-${fakes.pedidos.length}`, agendadaPara: "", jaEstavaNaFila: false };
  },
}));

import { rodarCampanhasDeLigacao } from "./rodada";

type Linha = Record<string, unknown>;

function banco(tabelas: Record<string, Linha[]>) {
  return {
    from: (tabela: string) => {
      const linhas = (tabelas[tabela] ??= []);
      const filtros: Array<(l: Linha) => boolean> = [];
      let patch: Linha | null = null;
      let limite = Infinity;
      let contar = false;
      const executar = () => {
        const alvo = linhas.filter((l) => filtros.every((f) => f(l))).slice(0, limite);
        if (patch) for (const l of alvo) Object.assign(l, patch);
        return alvo;
      };
      const q: Record<string, unknown> = {
        select: (_c?: string, o?: { count?: string }) => ((contar = Boolean(o?.count)), q),
        update: (p: Linha) => ((patch = p), q),
        eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
        in: (c: string, vs: unknown[]) => (filtros.push((l) => vs.includes(l[c])), q),
        lte: (c: string, v: string) => (filtros.push((l) => String(l[c]) <= v), q),
        order: () => q,
        limit: (n: number) => ((limite = n), q),
        maybeSingle: async () => ({ data: executar()[0] ?? null, error: null }),
        then: (ok: (r: unknown) => void) => {
          const r = executar();
          return ok(contar ? { count: r.length, data: null, error: null } : { data: r, error: null });
        },
      };
      return q;
    },
  } as never;
}

const AGORA = new Date("2026-11-11T15:00:00Z");
const ORG = "org1";

function campanha(extra: Linha = {}): Linha {
  return { id: "c1", organization_id: ORG, situacao: "rodando", motivo: "validar_numero", simultaneas: 2, tentativas_max: 2, intervalo_minutos: 60, ...extra };
}
function contato(id: string, extra: Linha = {}): Linha {
  return {
    id,
    organization_id: ORG,
    campanha_id: "c1",
    lead_id: `lead-${id}`,
    situacao: "pendente",
    tentativas: 0,
    proxima_em: "2026-11-11T14:00:00.000Z",
    ultima_ligacao_id: null,
    ...extra,
  };
}

describe("rodada das campanhas de ligação", () => {
  beforeEach(() => {
    fakes.pedidos = [];
    fakes.recusar = new Set();
  });

  it("libera só até o limite de ligações ao mesmo tempo", async () => {
    const t = { voice_call_campaigns: [campanha()], voice_call_campaign_contacts: [contato("a"), contato("b"), contato("c")], voice_calls: [] };
    const r = await rodarCampanhasDeLigacao(banco(t), { agora: AGORA });
    expect(r.liberadas).toBe(2);
    expect(fakes.pedidos).toEqual(["lead-a", "lead-b"]);
    expect(t.voice_call_campaign_contacts.map((c) => c.situacao)).toEqual(["em_ligacao", "em_ligacao", "pendente"]);
    expect(t.voice_call_campaign_contacts[0]!.tentativas).toBe(1);
  });

  it("não atendeu volta depois do intervalo; conversou conclui; tentativa esgotada encerra", async () => {
    const t = {
      voice_call_campaigns: [campanha({ simultaneas: 1 })],
      voice_call_campaign_contacts: [
        contato("a", { situacao: "em_ligacao", tentativas: 1, ultima_ligacao_id: "l1" }),
        contato("b", { situacao: "em_ligacao", tentativas: 1, ultima_ligacao_id: "l2" }),
        contato("c", { situacao: "em_ligacao", tentativas: 2, ultima_ligacao_id: "l3" }),
      ],
      voice_calls: [
        { id: "l1", organization_id: ORG, status: "ended", metadata: { ligacao_ia: metaCom("nao_atendeu") } },
        { id: "l2", organization_id: ORG, status: "ended", metadata: { ligacao_ia: metaCom("numero_confirmado") } },
        { id: "l3", organization_id: ORG, status: "ended", metadata: { ligacao_ia: metaCom("nao_atendeu") } },
      ],
    };
    const r = await rodarCampanhasDeLigacao(banco(t), { agora: AGORA });
    const [a, b, c] = t.voice_call_campaign_contacts;
    expect(a).toMatchObject({ situacao: "pendente", resultado: "nao_atendeu", proxima_em: "2026-11-11T16:00:00.000Z" });
    expect(b).toMatchObject({ situacao: "concluido", resultado: "numero_confirmado" });
    expect(c).toMatchObject({ situacao: "esgotado", resultado: "nao_atendeu" });
    expect(r).toMatchObject({ devolvidos: 1, concluidos: 2, liberadas: 0 });
    expect(t.voice_call_campaigns[0]!.situacao).toBe("rodando");
  });

  it("recusa do limite do dia espera e não encerra o contato", async () => {
    fakes.recusar.add("lead-a");
    const t = { voice_call_campaigns: [campanha()], voice_call_campaign_contacts: [contato("a")], voice_calls: [] };
    await rodarCampanhasDeLigacao(banco(t), { agora: AGORA });
    expect(t.voice_call_campaign_contacts[0]).toMatchObject({ situacao: "pendente", proxima_em: "2026-11-11T21:00:00.000Z" });
    expect(t.voice_call_campaigns[0]!.situacao).toBe("rodando");
  });

  it("ligação ainda em andamento ocupa a vaga", async () => {
    const t = {
      voice_call_campaigns: [campanha({ simultaneas: 1 })],
      voice_call_campaign_contacts: [contato("a", { situacao: "em_ligacao", tentativas: 1, ultima_ligacao_id: "l1" }), contato("b")],
      voice_calls: [{ id: "l1", organization_id: ORG, status: "connected", metadata: {} }],
    };
    const r = await rodarCampanhasDeLigacao(banco(t), { agora: AGORA });
    expect(r.liberadas).toBe(0);
    expect(fakes.pedidos).toEqual([]);
  });

  it("sem ninguém na fila nem em ligação, a campanha conclui", async () => {
    const t = {
      voice_call_campaigns: [campanha()],
      voice_call_campaign_contacts: [contato("a", { situacao: "concluido", resultado: "numero_confirmado" })],
      voice_calls: [],
    };
    const r = await rodarCampanhasDeLigacao(banco(t), { agora: AGORA });
    expect(r.campanhasConcluidas).toBe(1);
    expect(t.voice_call_campaigns[0]!.situacao).toBe("concluida");
  });

  it("repetição por resultado: cada resultado espera o seu tempo, e fora do mapa encerra", async () => {
    const t = {
      voice_call_campaigns: [campanha({ simultaneas: 1, tentativas_max: 3, repeticao: { nao_atendeu: 30, remarcar: 1440 } })],
      voice_call_campaign_contacts: [
        contato("a", { situacao: "em_ligacao", tentativas: 1, ultima_ligacao_id: "l1" }),
        contato("b", { situacao: "em_ligacao", tentativas: 1, ultima_ligacao_id: "l2" }),
        contato("c", { situacao: "em_ligacao", tentativas: 1, ultima_ligacao_id: "l3" }),
      ],
      voice_calls: [
        { id: "l1", organization_id: ORG, status: "ended", metadata: { ligacao_ia: metaCom("nao_atendeu") } },
        { id: "l2", organization_id: ORG, status: "ended", metadata: { ligacao_ia: metaCom("remarcar") } },
        { id: "l3", organization_id: ORG, status: "ended", metadata: { ligacao_ia: metaCom("falhou") } },
      ],
    };
    await rodarCampanhasDeLigacao(banco(t), { agora: AGORA });
    const [a, b, c] = t.voice_call_campaign_contacts;
    expect(a).toMatchObject({ situacao: "pendente", proxima_em: "2026-11-11T15:30:00.000Z" });
    expect(b).toMatchObject({ situacao: "pendente", proxima_em: "2026-11-12T15:00:00.000Z" });
    expect(c).toMatchObject({ situacao: "esgotado", resultado: "falhou" });
  });

  it("fora do horário da campanha não libera e empurra a vez para a abertura", async () => {
    const t = {
      voice_call_campaigns: [campanha({ janela: { dias: [1, 2, 3, 4, 5], inicio: "18:00", fim: "20:00", pausas: [] } })],
      voice_call_campaign_contacts: [contato("a")],
      voice_calls: [],
      organizations: [{ id: ORG, timezone: "America/Sao_Paulo" }],
    };
    const r = await rodarCampanhasDeLigacao(banco(t), { agora: AGORA });
    expect(r.liberadas).toBe(0);
    expect(fakes.pedidos).toEqual([]);
    expect(t.voice_call_campaign_contacts[0]!.proxima_em).toBe("2026-11-11T21:00:00.000Z");
  });

  it("campanha de empresa fora da lista não roda", async () => {
    const t = { voice_call_campaigns: [campanha()], voice_call_campaign_contacts: [contato("a")], voice_calls: [] };
    const r = await rodarCampanhasDeLigacao(banco(t), { agora: AGORA, organizacoes: ["outra"] });
    expect(r.campanhas).toBe(0);
    expect(fakes.pedidos).toEqual([]);
  });
});

function metaCom(resultado: string) {
  return {
    motivo: "validar_numero",
    agendada_para: "x",
    pedida_em: "x",
    pedida_por: { tipo: "campanha", id: "c1" },
    appointment_id: null,
    observacao: null,
    resultado,
    resumo: null,
    motivo_da_recusa: null,
    concluida_em: "x",
    tarefa_id: null,
  };
}
