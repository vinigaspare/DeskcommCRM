/**
 * A GRAVAÇÃO FINAL DO DRENO SÓ VALE PARA QUEM AINDA SEGURA A LINHA.
 *
 * Um handler que passa da janela do reclamador perde a linha: ela volta à fila
 * e outro dreno a reclama e conclui. A gravação tardia do primeiro dreno não
 * pode atropelar esse desfecho, nem disparar o aviso de evento morto. E um erro
 * na gravação final fica no log com o `event_id`, em vez de sumir.
 *
 * Drain e dispatcher REAIS; o banco é uma tabela em memória que aplica os
 * filtros do PostgREST que o dreno usa.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const registro = vi.hoisted(() => ({ erros: [] as Array<Record<string, unknown>>, avisos: 0 }));

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/logger", () => ({
  logger: {
    error: (_m: string, ctx: Record<string, unknown>) => void registro.erros.push(ctx),
    warn: () => undefined,
    info: () => undefined,
    debug: () => undefined,
  },
}));

import { registerHandler } from "@/lib/event-log/dispatcher";
import { drainEventLog } from "@/lib/event-log/drain";

type Linha = Record<string, unknown>;
type Filtro = (l: Linha) => boolean;

function filtroOr(expr: string): Filtro {
  const partes = expr.split(",").map((p) => p.split("."));
  return (l) =>
    partes.some(([col, op, ...resto]) => {
      const v = resto.join(".");
      if (op === "is" && v === "null") return l[col!] == null;
      if (op === "lte") return l[col!] != null && String(l[col!]) <= v;
      throw new Error(`or não suportado: ${expr}`);
    });
}

/** `falharDesfecho`: a gravação que não é o claim devolve erro de banco. */
function banco(tabelas: Record<string, Linha[]>, opcoes: { falharDesfecho?: boolean } = {}) {
  function from(tabela: string) {
    const filtros: Filtro[] = [];
    let patch: Linha | null = null;
    let colunas: string | null = null;
    const q: Record<string, unknown> = {
      select: (c: string) => ((colunas = c), q),
      update: (p: Linha) => ((patch = p), q),
      // O aviso de evento morto é um insert em `agent_inbox_items`.
      insert: async () => {
        if (tabela === "agent_inbox_items") registro.avisos += 1;
        return { data: null, error: null };
      },
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
      neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), q),
      lt: (c: string, v: unknown) => (filtros.push((l) => String(l[c]) < String(v)), q),
      in: (c: string, v: unknown[]) => (filtros.push((l) => v.includes(l[c])), q),
      or: (expr: string) => (filtros.push(filtroOr(expr)), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: null, error: null }),
      then: async (resolve: (r: unknown) => void) => {
        if (
          patch &&
          patch.status !== "processing" &&
          opcoes.falharDesfecho &&
          tabela === "event_log"
        ) {
          resolve({ data: null, error: { message: "conexão caiu" } });
          return;
        }
        const linhas = (tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
        if (patch) for (const l of linhas) Object.assign(l, patch);
        const pick = (l: Linha) =>
          colunas
            ? Object.fromEntries(
                colunas.split(",").map((c) => [c.trim(), structuredClone(l[c.trim()])]),
              )
            : structuredClone(l);
        resolve({ data: linhas.map(pick), error: null });
      },
    };
    return q;
  }
  const rpc = async (_fn: string, a: { p_tipos: string[] }) => ({
    data: (tabelas.event_log ?? [])
      .filter((l) => l.status === "pending" && a.p_tipos.includes(String(l.event_type)))
      .map((l) => ({ id: l.id })),
    error: null,
  });
  return { from, rpc } as never;
}

const LENTO = "teste-desfecho-tardio.v1";
let tabelas: Record<string, Linha[]>;
/** O que o handler lento faz "enquanto roda": outro dreno conclui a linha. */
let enquantoRoda: () => void;

beforeAll(() => {
  registerHandler({
    key: LENTO,
    naOrgParada: "roda",
    events: [LENTO],
    async handle() {
      enquantoRoda();
      return { consumer_key: LENTO, status: "error", detail: "demorou demais" };
    },
  });
});

beforeEach(() => {
  registro.erros = [];
  registro.avisos = 0;
  tabelas = {
    event_log: [
      {
        id: "fb640000-0000-4000-8000-0000000000e1",
        organization_id: "org-1",
        event_type: LENTO,
        entity_kind: "lead",
        entity_id: "lead-1",
        payload: {},
        metadata: {},
        consumed_by: [] as string[],
        attempts: 4,
        status: "pending",
        next_attempt_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
    organizations: [{ id: "org-1", status: "active" }],
  };
  enquantoRoda = () => undefined;
});

describe("desfecho do dreno", () => {
  it("⭐ gravação tardia não atropela o desfecho de quem reclamou a linha, nem avisa morte", async () => {
    enquantoRoda = () => {
      // O reclamador devolveu a linha, e outro dreno a concluiu.
      Object.assign(tabelas.event_log![0]!, { status: "done", consumed_by: [LENTO], attempts: 5 });
    };
    await drainEventLog(banco(tabelas));
    const linha = tabelas.event_log![0]!;
    expect(linha.status).toBe("done");
    expect(linha.consumed_by).toEqual([LENTO]);
    expect(linha.last_error).toBeUndefined();
    expect(registro.avisos, "o aviso de evento morto saiu para um evento que não morreu").toBe(0);
  });

  it("CONTROLE: sem ninguém no meio, o erro na 5ª tentativa mata o evento e avisa", async () => {
    await drainEventLog(banco(tabelas));
    expect(tabelas.event_log![0]!.status).toBe("dead");
    expect(registro.avisos).toBe(1);
  });

  it("⭐ erro na gravação final fica no log com o event_id, sem aviso de morte", async () => {
    await drainEventLog(banco(tabelas, { falharDesfecho: true }));
    expect(tabelas.event_log![0]!.status).toBe("processing");
    expect(registro.erros.some((e) => e.event_id === "fb640000-0000-4000-8000-0000000000e1")).toBe(
      true,
    );
    expect(registro.avisos).toBe(0);
  });
});
