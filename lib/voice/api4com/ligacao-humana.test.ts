/**
 * A pessoa liga pelo CRM (Fase 2 da paridade com a 3C): o pedido sai com o
 * token e o ramal dela e só ids no metadata, cada recusa da API4COM vira frase
 * e fecha o registro, a ligação fecha uma vez só (pelo aviso ou pela lista) e
 * só quem ligou, ou gerente, marca o resultado.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as ModuloPodeLigar from "../ligacao-ia/pode-ligar";
import type * as ModuloDaLinha from "./linha";

const estado = vi.hoisted(() => ({
  linha: null as null | Record<string, unknown>,
  fatos: null as null | Record<string, unknown>,
  atividades: [] as Array<Record<string, unknown>>,
  auditorias: [] as Array<Record<string, unknown>>,
  tokenInvalido: [] as string[],
}));

vi.mock("@/lib/audit", () => ({ audit: async (a: Record<string, unknown>) => void estado.auditorias.push(a) }));
vi.mock("@/lib/leads/activity-emitter", () => ({
  emitLeadActivity: async (_db: unknown, a: Record<string, unknown>) => {
    estado.atividades.push(a);
    return { ok: true };
  },
}));
vi.mock("@/lib/organizacao/operante", () => ({ idsDeOrgsParadas: async () => ["org-parada"] }));
vi.mock("./linha", () => ({
  lerLinha: async () => estado.linha,
  marcarTokenInvalido: async (_db: unknown, _org: string, id: string) => void estado.tokenInvalido.push(id),
}));
vi.mock("../ligacao-ia/pode-ligar", async (original) => ({
  ...(await original<typeof ModuloPodeLigar>()),
  carregarContextoParaLigar: async () => ({ fatos: estado.fatos, negocio: estado.fatos?.negocio ?? null }),
}));

import {
  decidirSePessoaPodeLigar,
  fecharLigacaoHumana,
  fecharLigacoesPelaLista,
  ligarPelaLinha,
  refletirAvisoNaLigacaoHumana,
  registrarResultado,
} from "./ligacao-humana";

type Linha = Record<string, unknown>;

const pega = (l: Linha, caminho: string) =>
  caminho.split("->").reduce<unknown>((v, k) => (v as Record<string, unknown> | null | undefined)?.[k], l);

/** Supabase de mentira com o que estas consultas usam. */
function bancoFalso(tabelas: Record<string, Linha[]>) {
  let seq = 0;
  const from = (tabela: string) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let patch: Linha | null = null;
    let novo: Linha | null = null;
    let limite = Infinity;
    const linhas = () => (tabelas[tabela] ??= []);
    const executar = () => {
      if (novo) {
        const l = { id: `lig-${++seq}`, created_at: new Date().toISOString(), ...novo };
        linhas().push(l);
        novo = null;
        return [l];
      }
      const alvo = linhas().filter((l) => filtros.every((f) => f(l))).slice(0, limite);
      if (patch) for (const l of alvo) Object.assign(l, JSON.parse(JSON.stringify(patch)));
      return alvo;
    };
    const q = {
      select: () => q,
      insert: (l: Linha) => ((novo = l), q),
      update: (p: Linha) => ((patch = p), q),
      eq: (c: string, v: unknown) => (filtros.push((l) => pega(l, c) === v), q),
      neq: (c: string, v: unknown) => (filtros.push((l) => pega(l, c) !== v), q),
      gte: (c: string, v: string) => (filtros.push((l) => String(pega(l, c)) >= v), q),
      not: (c: string, _op: string, _v: null) => (filtros.push((l) => pega(l, c) != null), q),
      order: () => q,
      limit: (n: number) => ((limite = n), q),
      maybeSingle: async () => ({ data: executar()[0] ?? null, error: null }),
      single: async () => ({ data: executar()[0] ?? null, error: null }),
      then: (ok: (r: unknown) => void) => ok({ data: executar(), error: null }),
    };
    return q;
  };
  return { from } as never;
}

const ORG = "0b8a1f0e-0000-4000-8000-000000000001";
const LEAD = "0b8a1f0e-0000-4000-8000-000000000003";
const PESSOA = "0b8a1f0e-0000-4000-8000-0000000000aa";
const AGORA = new Date("2026-11-12T15:00:00Z");

const fatosOk = () => ({
  empresaOperante: true,
  agenteDeVozId: null,
  troncoEndpoint: null,
  negocio: { id: LEAD },
  contato: { id: "contato-1", phone_number: "+55 54 99117-0647", is_blocked: false, is_personal: false, is_anonymized: false, kind: "person", consent: {}, name: "Ana", display_name: null },
  ligacoesDaIaHoje: 9,
  maxPorDia: 1,
  pausaPorResultado: true,
  numeroExcluido: false,
});

function respostaJson(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  estado.linha = { id: "linha-1", token: "tok-da-pessoa", ramal: "1045", situacao: "ativa" };
  estado.fatos = fatosOk();
  estado.atividades = [];
  estado.auditorias = [];
  estado.tokenInvalido = [];
});

describe("quem pode receber a ligação da pessoa", () => {
  it("vale a régua da IA menos o que é só dela: sem agente, sem tronco, limite do dia e pausa não barram", () => {
    expect(decidirSePessoaPodeLigar(fatosOk() as never)).toEqual({ ok: true });
    const recusou = { ...fatosOk(), contato: { ...fatosOk().contato, consent: { ligacao: { declined_at: "2026-11-01" } } } };
    expect(decidirSePessoaPodeLigar(recusou as never)).toEqual({ ok: false, motivo: "recusou_ligacao" });
    expect(decidirSePessoaPodeLigar({ ...fatosOk(), numeroExcluido: true } as never)).toEqual({ ok: false, motivo: "numero_excluido" });
    expect(decidirSePessoaPodeLigar({ ...fatosOk(), contato: { ...fatosOk().contato, is_blocked: true } } as never)).toEqual({
      ok: false,
      motivo: "contato_bloqueado",
    });
  });
});

describe("ligar pela linha da pessoa", () => {
  it("sem linha não pede nada", async () => {
    estado.linha = null;
    const f = vi.fn();
    const db = bancoFalso({});
    expect(await ligarPelaLinha({ admin: db, orgId: ORG, userId: PESSOA, leadId: LEAD, gateway: "nautilus", agora: AGORA, fetch: f })).toEqual({
      ok: false,
      motivo: "sem_linha",
    });
    expect(f).not.toHaveBeenCalled();
  });

  it("cria o registro antes, pede com o token e o ramal da pessoa e só ids no metadata", async () => {
    const tabelas: Record<string, Linha[]> = { voice_calls: [] };
    let pedido: { url: string; init: RequestInit } | null = null;
    const f = vi.fn(async (url: string, init: RequestInit) => {
      // Na hora do pedido a linha já existe.
      expect(tabelas.voice_calls).toHaveLength(1);
      pedido = { url, init };
      return respostaJson({ status: "200", id: "api4com-1", message: "successful request" });
    });
    const r = await ligarPelaLinha({ admin: bancoFalso(tabelas), orgId: ORG, userId: PESSOA, leadId: LEAD, gateway: "nautilus", agora: AGORA, fetch: f as never });
    expect(r).toEqual({ ok: true, ligacaoId: "lig-1", semResposta: false });
    const l = tabelas.voice_calls![0]!;
    expect(l).toMatchObject({ handled_by: "human", provider: "sip", direction: "outbound", status: "ringing", owner_user_id: PESSOA, lead_id: LEAD, peer_phone: "5554991170647" });
    expect((l.metadata as { api4com: { id: string } }).api4com.id).toBe("api4com-1");
    expect((pedido!.init.headers as Record<string, string>).Authorization).toBe("tok-da-pessoa");
    const corpo = JSON.parse(String(pedido!.init.body));
    expect(corpo).toEqual({
      extension: "1045",
      caller: "1045",
      called: "+5554991170647",
      metadata: { gateway: "nautilus", empresa: ORG, negocio: LEAD, ligacao: "lig-1" },
    });
    expect(estado.auditorias.map((a) => a.action)).toEqual(["voice.human_call_started"]);
  });

  it("Webphone fechado (424) fecha o registro com a recusa, e 401 marca o token como recusado", async () => {
    const tabelas: Record<string, Linha[]> = { voice_calls: [] };
    const r = await ligarPelaLinha({
      admin: bancoFalso(tabelas),
      orgId: ORG,
      userId: PESSOA,
      leadId: LEAD,
      gateway: "nautilus",
      agora: AGORA,
      fetch: (async () => respostaJson({ error: { errorCode: "WEBPHONE_OFFLINE" } }, 424)) as never,
    });
    expect(r).toEqual({ ok: false, motivo: "webphone_offline", ligacaoId: "lig-1" });
    expect(tabelas.voice_calls![0]).toMatchObject({ status: "ended", end_reason: "failed", metadata: { ligacao_humana: { recusa: "webphone_offline" } } });
    expect(estado.tokenInvalido).toEqual([]);

    const r401 = await ligarPelaLinha({
      admin: bancoFalso({ voice_calls: [] }),
      orgId: ORG,
      userId: PESSOA,
      leadId: LEAD,
      gateway: "nautilus",
      agora: AGORA,
      fetch: (async () => respostaJson({}, 401)) as never,
    });
    expect(r401).toMatchObject({ ok: false, motivo: "token_invalido" });
    expect(estado.tokenInvalido).toEqual(["linha-1"]);
    expect(estado.auditorias).toEqual([]);
  });

  it("com uma ligação dela ainda aberta, recusa a próxima", async () => {
    const tabelas = {
      voice_calls: [{ id: "aberta", organization_id: ORG, owner_user_id: PESSOA, handled_by: "human", provider: "sip", status: "ringing", created_at: new Date(AGORA.getTime() - 60_000).toISOString() }],
    };
    const f = vi.fn();
    expect(await ligarPelaLinha({ admin: bancoFalso(tabelas), orgId: ORG, userId: PESSOA, leadId: LEAD, gateway: "nautilus", agora: AGORA, fetch: f })).toEqual({
      ok: false,
      motivo: "em_ligacao",
    });
    expect(f).not.toHaveBeenCalled();
  });
});

const aberta = (extra: Linha = {}): Linha => ({
  id: "lig-9",
  organization_id: ORG,
  owner_user_id: PESSOA,
  lead_id: LEAD,
  contact_id: "contato-1",
  handled_by: "human",
  provider: "sip",
  status: "ringing",
  created_at: new Date(AGORA.getTime() - 5 * 60_000).toISOString(),
  metadata: { ligacao_humana: { ramal: "1045" }, api4com: { pedida_em: "x", ramal: "1045" } },
  ...extra,
});

describe("o fim da ligação", () => {
  it("o aviso de atendida põe em ligação e o de fim fecha uma vez só, com a atividade no negócio", async () => {
    const tabelas = { voice_calls: [aberta()] };
    const db = bancoFalso(tabelas);
    await refletirAvisoNaLigacaoHumana(db, { eventType: "channel-answer" }, { empresa: ORG, ligacao: "lig-9" }, AGORA);
    expect(tabelas.voice_calls[0]).toMatchObject({ status: "connected", answered_at: AGORA.toISOString() });

    const fim = { eventType: "channel-hangup" as const, duration: 95, hangupCause: "NORMAL_CLEARING", recordUrl: "https://listener.api4com.com/files/listen/a.mp3" };
    await refletirAvisoNaLigacaoHumana(db, fim, { empresa: ORG, ligacao: "lig-9" }, AGORA);
    await refletirAvisoNaLigacaoHumana(db, fim, { empresa: ORG, ligacao: "lig-9" }, AGORA);
    expect(tabelas.voice_calls[0]).toMatchObject({ status: "ended", duration_ms: 95_000, end_reason: "normal", ended_at: AGORA.toISOString() });
    expect((tabelas.voice_calls[0]!.metadata as { api4com: { gravacao: string } }).api4com.gravacao).toContain("listener.api4com.com");
    expect(estado.atividades).toHaveLength(1);
    expect(estado.atividades[0]).toMatchObject({ type: "voice_call", actor: { type: "user", id: PESSOA }, leadId: LEAD, reason: "Ligação pelo CRM, 1 min 35 s de conversa." });
  });

  it("o aviso e a rodada chegando juntos: os dois leram a linha aberta, e só um fecha e escreve no negócio", async () => {
    const tabelas = { voice_calls: [aberta()] };
    const db = bancoFalso(tabelas);
    const lida = JSON.parse(JSON.stringify(tabelas.voice_calls[0]));
    const fim = { terminou: AGORA, duracaoS: 30, causa: "NORMAL_CLEARING", gravacao: null };
    expect(await fecharLigacaoHumana(db, lida, fim)).toBe(true);
    expect(await fecharLigacaoHumana(db, lida, fim)).toBe(false);
    expect(estado.atividades).toHaveLength(1);
  });

  it("o aviso não mexe em ligação da IA", async () => {
    const tabelas = { voice_calls: [aberta({ handled_by: "ai" })] };
    await refletirAvisoNaLigacaoHumana(bancoFalso(tabelas), { eventType: "channel-hangup", duration: 10 }, { empresa: ORG, ligacao: "lig-9" }, AGORA);
    expect(tabelas.voice_calls[0]!.status).toBe("ringing");
    expect(estado.atividades).toHaveLength(0);
  });

  it("a rodada acha a ligação na lista do ramal pelo nosso id, e sem notícia por 2 horas fecha sem resultado", async () => {
    const velha = aberta({ id: "lig-velha", created_at: new Date(AGORA.getTime() - 3 * 60 * 60_000).toISOString() });
    const parada = aberta({ id: "lig-parada", organization_id: "org-parada" });
    const tabelas = { voice_calls: [aberta(), velha, parada] };
    const f = vi.fn(async (url: string) => {
      expect(decodeURIComponent(url)).toContain('"from":"1045"');
      return respostaJson({
        data: [
          // Outra pessoa da conta, mesmo minuto: não é nossa.
          { id: "x", from: "1046", started_at: "2026-11-12T14:56:00.000Z", ended_at: "2026-11-12T14:57:00.000Z", duration: 30, hangup_cause: "NORMAL_CLEARING", record_url: null, metadata: {} },
          { id: "y", from: "1045", started_at: "2026-11-12T14:56:10.000Z", ended_at: "2026-11-12T14:56:40.000Z", duration: 0, hangup_cause: "NO_ANSWER", record_url: null, metadata: { ligacao: "lig-9" } },
        ],
      });
    });
    const r = await fecharLigacoesPelaLista(bancoFalso(tabelas), { agora: AGORA }, { fetch: f as never });
    expect(r).toEqual({ verificadas: 2, fechadas: 1, sem_retorno: 1, falharam: 0 });
    // A lista diz "14:56:40Z", mas é hora de Brasília: 17:56:40 UTC.
    expect(tabelas.voice_calls[0]).toMatchObject({ status: "ended", end_reason: "timeout", duration_ms: 0, answered_at: null, ended_at: "2026-11-12T17:56:40.000Z" });
    expect(tabelas.voice_calls[1]).toMatchObject({ status: "ended", end_reason: "failed", metadata: { ligacao_humana: { sem_retorno: true } } });
    expect(tabelas.voice_calls[2]!.status).toBe("ringing");
    expect(estado.atividades.map((a) => a.type)).toEqual(["voice_call_unanswered"]);

    const segunda = await fecharLigacoesPelaLista(bancoFalso(tabelas), { agora: AGORA }, { fetch: f as never });
    expect(segunda).toEqual({ verificadas: 0, fechadas: 0, sem_retorno: 0, falharam: 0 });
  });
});

describe("o resultado que a pessoa marca", () => {
  const fechada = () => ({ voice_calls: [aberta({ status: "ended" })] });

  it("quem ligou marca; outra pessoa não; gerente marca a de qualquer um; ligação aberta espera", async () => {
    const tabelas = fechada();
    const base = { admin: bancoFalso(tabelas), orgId: ORG, ligacaoId: "lig-9", resultado: "agendou" as const, anotacao: "Volta na sexta", agora: AGORA };
    expect(await registrarResultado({ ...base, userId: "outra", podeDeOutros: false })).toEqual({ ok: false, motivo: "nao_e_sua" });
    expect(await registrarResultado({ ...base, userId: PESSOA, podeDeOutros: false })).toEqual({ ok: true });
    expect((tabelas.voice_calls[0]!.metadata as { ligacao_humana: Linha }).ligacao_humana).toMatchObject({ ramal: "1045", resultado: "agendou", anotacao: "Volta na sexta" });
    expect(await registrarResultado({ ...base, userId: "gerente", podeDeOutros: true })).toEqual({ ok: true });
    const abertas = { voice_calls: [aberta()] };
    expect(await registrarResultado({ ...base, admin: bancoFalso(abertas), userId: PESSOA, podeDeOutros: false })).toEqual({ ok: false, motivo: "aberta" });
  });
});

describe("a hora da lista da API4COM", () => {
  it("é a de Brasília, mesmo marcada como UTC (medido: pedida 15:00:56 UTC, voltou 12:01:06Z)", async () => {
    const { horaDaApi4com } = await import("./cliente");
    expect(horaDaApi4com("2026-11-12T12:01:06.000Z")?.toISOString()).toBe("2026-11-12T15:01:06.000Z");
    expect(horaDaApi4com("2026-10-23 14:02:11")?.toISOString()).toBe("2026-10-23T17:02:11.000Z");
    expect(horaDaApi4com(null)).toBeNull();
    expect(horaDaApi4com("lixo")).toBeNull();
  });
});

describe("a gravação", () => {
  it("segue o 302 do listener só para https em *.api4com.com", async () => {
    const { buscarGravacao } = await import("./cliente");
    const saltos: string[] = [];
    const f = (destino: string) =>
      (async (u: URL) => {
        saltos.push(u.hostname);
        return u.hostname === "listener.api4com.com"
          ? new Response(null, { status: 302, headers: { location: destino } })
          : new Response("mp3", { status: 200, headers: { "content-type": "audio/mpeg" } });
      }) as never;
    const url = new URL("https://listener.api4com.com/files/listen/a.mp3");
    expect((await buscarGravacao(url, null, f("https://fs6.api4com.com/recordings/a.mp3"))).status).toBe(200);
    expect(saltos).toEqual(["listener.api4com.com", "fs6.api4com.com"]);
    expect((await buscarGravacao(url, null, f("https://evil.example.com/a.mp3"))).status).toBe(502);
    expect((await buscarGravacao(url, null, f("http://fs6.api4com.com/a.mp3"))).status).toBe(502);
    expect((await buscarGravacao(url, null, f("https://api4com.com.evil.io/a.mp3"))).status).toBe(502);
  });
});

describe("para onde vão os avisos da linha", () => {
  it("só com https público e segredo", async () => {
    const { webhookDaLinha } = await vi.importActual<typeof ModuloDaLinha>("./linha");
    expect(webhookDaLinha("https://crm.exemplo.com.br/", "seg", "nautilus")).toEqual({
      url: "https://crm.exemplo.com.br/api/v1/webhooks/api4com/seg",
      gateway: "nautilus",
    });
    expect(webhookDaLinha("http://crm.exemplo.com.br", "seg", "nautilus")).toBeNull();
    expect(webhookDaLinha("https://localhost:3000", "seg", "nautilus")).toBeNull();
    expect(webhookDaLinha("https://crm.exemplo.com.br", "", "nautilus")).toBeNull();
  });
});
