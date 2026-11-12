/**
 * A ligação da IA pela API4COM (6.6, Fase A): o cliente fala como a
 * documentação pede, o aviso do webhook cai na ligação certa uma vez só, e a
 * discagem grava o pedido antes de chamar e não repete sem resposta.
 */
import { describe, expect, it, vi } from "vitest";

import { aplicarAvisoDaApi4com, avisoDaApi4comSchema } from "./aviso";
import { ErroDaApi4com, buscarLigacaoPeloNossoId, lerRamal, paraE164ComMais, pedirLigacao } from "./cliente";
import { criarDiscagemPelaApi4com } from "./discar";

type Linha = Record<string, unknown>;

/** Supabase de mentira: select/update com eq e neq, maybeSingle. */
function bancoFalso(linhas: Linha[]) {
  const from = () => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let patch: Linha | null = null;
    const q = {
      select: () => q,
      update: (p: Linha) => {
        patch = p;
        return q;
      },
      eq: (c: string, v: unknown) => {
        filtros.push((l) => l[c] === v);
        return q;
      },
      neq: (c: string, v: unknown) => {
        filtros.push((l) => l[c] !== v);
        return q;
      },
      maybeSingle: async () => ({ data: executar()[0] ?? null, error: null }),
      then: (ok: (r: unknown) => void) => ok({ data: executar(), error: null }),
    };
    const executar = () => {
      const alvo = linhas.filter((l) => filtros.every((f) => f(l)));
      if (patch) for (const l of alvo) Object.assign(l, JSON.parse(JSON.stringify(patch)));
      return alvo;
    };
    return q;
  };
  return { from } as never;
}

const ORG = "0b8a1f0e-0000-4000-8000-000000000001";
const LIG = "0b8a1f0e-0000-4000-8000-000000000002";

function respostaJson(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

describe("cliente da API4COM", () => {
  it("põe o + no número e recusa número curto", () => {
    expect(paraE164ComMais("5511987654321")).toBe("+5511987654321");
    expect(paraE164ComMais("+55 (11) 98765-4321")).toBe("+5511987654321");
    expect(() => paraE164ComMais("12345")).toThrow(ErroDaApi4com);
  });

  it("pede a ligação com o token cru, ramal em extension e caller, e o metadata", async () => {
    const f = vi.fn(async () => respostaJson({ status: "200", id: "1PkX", message: "successful request" }));
    const r = await pedirLigacao({ token: "tok", ramal: "1012", destino: "5511987654321", metadata: { gateway: "nautilus" } }, f as never);
    expect(r).toEqual({ id: "1PkX" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.api4com.com/api/v1/calls");
    expect((init.headers as Record<string, string>).Authorization).toBe("tok");
    expect(JSON.parse(init.body as string)).toEqual({
      extension: "1012",
      caller: "1012",
      called: "+5511987654321",
      metadata: { gateway: "nautilus" },
    });
  });

  it("sem resposta marca o erro como 'não repetir'; 424 não", async () => {
    const esgotou = vi.fn(async () => {
      throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
    });
    await expect(pedirLigacao({ token: "t", ramal: "1", destino: "5511987654321", metadata: {} }, esgotou as never)).rejects.toMatchObject({
      semResposta: true,
      codigo: "tempo_esgotado",
    });
    const recusou = vi.fn(async () => respostaJson({ error: { errorCode: "WEBPHONE_OFFLINE" } }, 424));
    await expect(pedirLigacao({ token: "t", ramal: "1", destino: "5511987654321", metadata: {} }, recusou as never)).rejects.toMatchObject({
      semResposta: false,
      status: 424,
    });
  });

  it("lê o ramal da integração sippulse e devolve null quando não há", async () => {
    const com = vi.fn(async () => respostaJson([{ id: 1, gateway: "sippulse", metadata: { domain: "x.api4com.com", username: "1012", password: "p" } }]));
    expect(await lerRamal("t", com as never)).toEqual({ domain: "x.api4com.com", username: "1012", password: "p" });
    const sem = vi.fn(async () => respostaJson([]));
    expect(await lerRamal("t", sem as never)).toBeNull();
  });

  it("acha a ligação na lista pelo id que foi no metadata", async () => {
    const f = vi.fn(async () =>
      respostaJson({ data: [{ id: "a", metadata: { ligacao: "outra" } }, { id: "b", call_price: 0.42, metadata: { ligacao: LIG } }] }),
    );
    expect((await buscarLigacaoPeloNossoId("t", LIG, f as never))?.call_price).toBe(0.42);
  });
});

describe("aviso do webhook", () => {
  const AGORA = new Date("2026-11-10T15:00:00Z");
  const base = { version: "v1.8", id: "2ee13fa4", direction: "outbound", metadata: { gateway: "nautilus", empresa: ORG, ligacao: LIG } };

  function ligacao(extra: Linha = {}): Linha[] {
    return [{ id: LIG, organization_id: ORG, metadata: { ligacao_ia: { motivo: "retomar" }, api4com: { pedida_em: "x" } }, ...extra }];
  }

  it("o atendimento grava atendida_em e o repetido não aplica de novo", async () => {
    const linhas = ligacao();
    const db = bancoFalso(linhas);
    const aviso = avisoDaApi4comSchema.parse({ ...base, eventType: "channel-answer", startedAt: "2026-11-10 12:00:05" });
    expect(await aplicarAvisoDaApi4com(db, aviso, { gateway: "nautilus", agora: AGORA })).toBe("aplicado");
    expect(await aplicarAvisoDaApi4com(db, aviso, { gateway: "nautilus", agora: AGORA })).toBe("repetido");
    const m = linhas[0]!.metadata as unknown as { api4com: { atendida_em: string; avisos: string[] }; ligacao_ia: unknown };
    expect(m.api4com.atendida_em).toBe(AGORA.toISOString());
    expect(m.api4com.avisos).toEqual(["channel-answer:2ee13fa4"]);
    expect(m.ligacao_ia).toEqual({ motivo: "retomar" });
  });

  it("o fim grava duração, causa e gravação", async () => {
    const linhas = ligacao();
    const aviso = avisoDaApi4comSchema.parse({
      ...base,
      eventType: "channel-hangup",
      duration: 42,
      hangupCause: "NORMAL_CLEARING",
      hangupCauseCode: "16",
      recordUrl: "https://listener.api4com.com/files/listen/x.mp3",
    });
    expect(await aplicarAvisoDaApi4com(bancoFalso(linhas), aviso, { gateway: "nautilus", agora: AGORA })).toBe("aplicado");
    const m = linhas[0]!.metadata as unknown as { api4com: { fim: { duracao_s: number; causa: string }; gravacao: string } };
    expect(m.api4com.fim.duracao_s).toBe(42);
    expect(m.api4com.fim.causa).toBe("NORMAL_CLEARING");
    expect(m.api4com.gravacao).toContain("listener.api4com.com");
  });

  it("outro gateway, outra empresa ou ligação que não saiu pela API4COM não casam", async () => {
    const aviso = (meta: Linha) => avisoDaApi4comSchema.parse({ ...base, eventType: "channel-answer", metadata: { ...base.metadata, ...meta } });
    expect(await aplicarAvisoDaApi4com(bancoFalso(ligacao()), aviso({ gateway: "outro" }), { gateway: "nautilus", agora: AGORA })).toBe("outro_gateway");
    expect(
      await aplicarAvisoDaApi4com(bancoFalso(ligacao()), aviso({ empresa: "0b8a1f0e-0000-4000-8000-000000000009" }), { gateway: "nautilus", agora: AGORA }),
    ).toBe("sem_ligacao");
    const semPedido = [{ id: LIG, organization_id: ORG, metadata: {} }];
    expect(await aplicarAvisoDaApi4com(bancoFalso(semPedido), aviso({}), { gateway: "nautilus", agora: AGORA })).toBe("sem_ligacao");
  });
});

describe("discagem pela API4COM", () => {
  const pedido = {
    toNumber: "5511987654321",
    trunkEndpoint: "PJSIP/x",
    channelId: "uuid-do-audiosocket",
    callerLabel: "ai",
    ligacaoId: LIG,
    organizationId: ORG,
    leadId: "lead-1",
  };

  it("grava o pedido antes de chamar, avisa a perna e guarda o id", async () => {
    const linhas: Linha[] = [{ id: LIG, organization_id: ORG, metadata: { ligacao_ia: {} } }];
    const ordem: string[] = [];
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      ordem.push(`post:${(linhas[0]!.metadata as { api4com?: { pedida_em?: string } }).api4com?.pedida_em ? "com-pedido" : "sem-pedido"}`);
      expect(JSON.parse(init.body as string).metadata).toEqual({ gateway: "nautilus", empresa: ORG, negocio: "lead-1", ligacao: LIG });
      return respostaJson({ id: "1PkX" });
    });
    const originar = criarDiscagemPelaApi4com(bancoFalso(linhas), {
      token: "t",
      ramal: "1012",
      gateway: "nautilus",
      aoPedir: (p) => ordem.push(`perna:${p.audioSocketUuid}`),
      aoDesistir: () => ordem.push("desistiu"),
      fetch: f as never,
    });
    await originar(pedido);
    expect(ordem).toEqual(["perna:uuid-do-audiosocket", "post:com-pedido"]);
    expect((linhas[0]!.metadata as { api4com: { id: string; ramal: string } }).api4com).toMatchObject({ id: "1PkX", ramal: "1012" });
  });

  it("sem resposta não lança nem desiste da perna; recusa lança e desiste", async () => {
    const linhas: Linha[] = [{ id: LIG, organization_id: ORG, metadata: {} }];
    const desistencias: string[] = [];
    const cfg = { token: "t", ramal: "1012", gateway: "nautilus", aoPedir: () => undefined, aoDesistir: (id: string) => void desistencias.push(id) };
    const esgotou = vi.fn(async () => {
      throw Object.assign(new Error("t"), { name: "TimeoutError" });
    });
    await expect(criarDiscagemPelaApi4com(bancoFalso(linhas), { ...cfg, fetch: esgotou as never })(pedido)).resolves.toBeUndefined();
    expect(desistencias).toEqual([]);
    const recusou = vi.fn(async () => respostaJson({ error: { errorCode: "X" } }, 424));
    await expect(criarDiscagemPelaApi4com(bancoFalso(linhas), { ...cfg, fetch: recusou as never })(pedido)).rejects.toBeInstanceOf(ErroDaApi4com);
    expect(desistencias).toEqual([LIG]);
    expect((linhas[0]!.metadata as { api4com: { erro: { status: number } } }).api4com.erro.status).toBe(424);
  });
});
