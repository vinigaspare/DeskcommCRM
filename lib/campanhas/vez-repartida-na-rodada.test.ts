/**
 * A rodada de campanhas reparte a vez entre as empresas.
 *
 * A fila era a das 30 campanhas em andamento mais antigas da instalação, e a
 * campanha parada no próprio ritmo segue em andamento: 30 de uma empresa tiravam
 * a vez de toda campanha iniciada depois, de qualquer empresa. Agora a ordem vem
 * de `fn_campanhas_da_rodada` (9957), que intercala as empresas e gira a cada
 * minuto; o SQL dela é provado no banco em `tests/invariants/lote3-voz.test.ts`.
 * Aqui se prova o lado da rodada: ela examina as campanhas que a função escolheu,
 * na ordem dela, e cai na ordem de início quando a função não responde.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.AI_CRED_AES_KEY ??= "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";
});

const avisos = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/logger", () => ({
  logger: { info: () => undefined, error: () => undefined, warn: (msg: string) => avisos.push(msg) },
}));

import { rodarUmaRodadaDeCampanha } from "@/lib/campanhas/rodada";

type Linha = Record<string, unknown>;

const EMPRESA_A = "fe000000-0000-4000-8000-00000000000a";
const EMPRESA_B = "fe000000-0000-4000-8000-00000000000b";
const AGORA = new Date("2026-11-10T15:00:00.000Z");

function campanha(id: string, org: string, minutosAtras: number): Linha {
  return {
    id,
    organization_id: org,
    channel_session_id: `numero-${id}`,
    status: "running",
    started_at: new Date(AGORA.getTime() - minutosAtras * 60_000).toISOString(),
    organizations: { status: "active" },
  };
}

/**
 * PostgREST em memória: `eq`, `in`, `lte`, `order` por `started_at`, `limit`, e o
 * `rpc` da vez quando `vez` é dado. `campaign_recipients` e o resto vêm vazios.
 */
function fakeAdmin(campanhas: Linha[], vez?: (p: { p_teto: number; p_vez: number }) => string[] | Error) {
  const pedidosDaVez: Array<{ p_teto: number; p_vez: number }> = [];
  const de = (tabela: string) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let limite = Infinity;
    let ordenar = false;
    let patch: Linha | null = null;
    const resolver = () => {
      let linhas = (tabela === "campaigns" ? campanhas : []).filter((l) => filtros.every((f) => f(l)));
      if (ordenar) linhas = [...linhas].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
      linhas = linhas.slice(0, limite);
      if (patch) for (const l of linhas) Object.assign(l, patch);
      return { data: linhas, error: null, count: linhas.length };
    };
    const b: Record<string, unknown> = new Proxy(
      {},
      {
        get(_alvo, metodo) {
          switch (metodo) {
            case "then":
              return (ok: (v: unknown) => unknown) => Promise.resolve(resolver()).then(ok);
            case "maybeSingle":
            case "single":
              return async () => ({ data: resolver().data[0] ?? null, error: null });
            case "update":
              return (p: Linha) => ((patch = p), b);
            case "eq":
              return (coluna: string, valor: unknown) => {
                if (coluna === "organizations.status") {
                  filtros.push((l) => (l.organizations as Linha | undefined)?.status === valor);
                } else filtros.push((l) => !(coluna in l) || l[coluna] === valor);
                return b;
              };
            case "in":
              return (coluna: string, valores: unknown[]) => (filtros.push((l) => valores.includes(l[coluna])), b);
            case "lte":
              return (coluna: string, valor: string) => (filtros.push((l) => !(coluna in l) || String(l[coluna]) <= valor), b);
            case "order":
              return (coluna: string) => ((ordenar = coluna === "started_at"), b);
            case "limit":
              return (n: number) => ((limite = n), b);
            default:
              return () => b;
          }
        },
      },
    );
    return b;
  };
  const admin: Record<string, unknown> = { from: de };
  if (vez) {
    admin.rpc = async (nome: string, args: { p_teto: number; p_vez: number }) => {
      if (nome !== "fn_campanhas_da_rodada") return { data: null, error: { message: `rpc inesperado ${nome}` } };
      pedidosDaVez.push(args);
      const r = vez(args);
      return r instanceof Error
        ? { data: null, error: { message: r.message } }
        : { data: r.map((campaign_id) => ({ campaign_id })), error: null };
    };
  }
  return { admin: admin as never, pedidosDaVez };
}

/** 30 campanhas antigas da empresa A e uma, iniciada depois, da empresa B. */
function cenario() {
  const daA = Array.from({ length: 30 }, (_, i) => campanha(`a${String(i).padStart(2, "0")}-camp`, EMPRESA_A, 600 - i));
  const daB = campanha("b00-camp", EMPRESA_B, 5);
  return { daA, daB, todas: [...daA, daB] };
}

/** A intercalação que a função devolve: a 1ª de cada empresa, depois a 2ª... */
function intercalada(todas: Linha[]): string[] {
  const porEmpresa = new Map<string, string[]>();
  for (const c of [...todas].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)))) {
    const org = String(c.organization_id);
    porEmpresa.set(org, [...(porEmpresa.get(org) ?? []), String(c.id)]);
  }
  const filas = [...porEmpresa.values()];
  const saida: string[] = [];
  for (let vez = 0; saida.length < todas.length; vez++) for (const f of filas) if (f[vez]) saida.push(f[vez]!);
  return saida;
}

describe("a vez repartida entre as empresas", () => {
  it("a campanha da empresa B entra na rodada mesmo atrás de 30 campanhas mais antigas da A", async () => {
    const { todas } = cenario();
    const { admin, pedidosDaVez } = fakeAdmin(todas, ({ p_teto }) => intercalada(todas).slice(0, p_teto));
    const r = await rodarUmaRodadaDeCampanha(admin, AGORA);
    expect(r.detalhe).toContain("b00-camp:");
    expect(pedidosDaVez).toEqual([{ p_teto: 30, p_vez: Math.floor(AGORA.getTime() / 60_000) }]);
  });

  it("a rodada segue a ordem que a função devolveu, não a ordem de início", async () => {
    const { todas } = cenario();
    const { admin } = fakeAdmin(todas, () => ["b00-camp", "a00-camp"]);
    const r = await rodarUmaRodadaDeCampanha(admin, AGORA);
    expect(r.detalhe.split(" ").map((d) => d.split(":")[0])).toEqual(["b00-camp", "a00-camp"]);
  });

  it("a função sem campanha nenhuma: rodada vazia", async () => {
    const { todas } = cenario();
    const { admin } = fakeAdmin(todas, () => []);
    const r = await rodarUmaRodadaDeCampanha(admin, AGORA);
    expect(r.detalhe).toBe("nada_a_fazer");
  });

  it("CONTROLE: a função falhou, a rodada segue pela ordem de início e avisa", async () => {
    avisos.length = 0;
    const { todas } = cenario();
    const { admin } = fakeAdmin(todas, () => new Error("função ausente"));
    const r = await rodarUmaRodadaDeCampanha(admin, AGORA);
    expect(r.detalhe).toContain("a00-camp:");
    expect(r.detalhe).not.toContain("b00-camp:");
    expect(avisos.some((a) => a.includes("vez repartida"))).toBe(true);
  });
});
