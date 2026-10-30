// @vitest-environment node
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  canalEntradaSchema,
  contarNaoLidas,
  enderecoDoChat,
  enxergaCanal,
  marcoDeLeitura,
  mencionadosDoCorpo,
  mensagemEntradaSchema,
  normalizarNomeDoCanal,
  anexoPertenceAoCanal,
  mensagemParaTela,
  nomeSeguroDoArquivo,
  outraPessoa,
  parDaDireta,
  podeApagar,
  podeEditar,
  resumoDosFios,
  tipoDoAnexo,
} from "@/lib/chat-da-equipe/regras";
import { montarMencao } from "@/lib/notifications/mentions";

/**
 * Nautilus: o chat da equipe. As regras puras primeiro; depois as rotas de
 * verdade contra um banco de mentira em memória, com a Alfa e a Beta lado a
 * lado: a Beta não lê, não escreve e não arquiva canal da Alfa, nem com o id.
 */

const ALFA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BETA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ANA = "11111111-1111-4111-8111-111111111111"; // Alfa, atendente
const BRUNO = "22222222-2222-4222-8222-222222222222"; // Alfa, atendente
const GERENTE = "33333333-3333-4333-8333-333333333333"; // Alfa, gerente
const BIA = "44444444-4444-4444-8444-444444444444"; // Beta, atendente

// ---------------------------------------------------------------------------
// Regras puras
// ---------------------------------------------------------------------------

describe("o nome do canal", () => {
  it("tira o #, põe em minúsculas e troca espaço por hífen, mantendo acento", () => {
    expect(normalizarNomeDoCanal("  #Pós Venda  ")).toBe("pós-venda");
    expect(normalizarNomeDoCanal("Vendas!!! 2027")).toBe("vendas-2027");
    expect(normalizarNomeDoCanal("--a  --  b--")).toBe("a-b");
    expect(normalizarNomeDoCanal("x".repeat(60))).toHaveLength(40);
  });

  it("⛔ nome que vira vazio é recusado", () => {
    expect(canalEntradaSchema.safeParse({ nome: "###" }).success).toBe(false);
    expect(canalEntradaSchema.safeParse({ nome: "geral" }).success).toBe(true);
    expect(canalEntradaSchema.parse({ nome: "Vendas", descricao: "  " })).toEqual({ nome: "vendas", descricao: null });
  });

  it("⛔ mensagem vazia, longa demais ou com resposta que não é id é recusada", () => {
    expect(mensagemEntradaSchema.safeParse({ corpo: "   " }).success).toBe(false);
    expect(mensagemEntradaSchema.safeParse({ corpo: "x".repeat(4001) }).success).toBe(false);
    expect(mensagemEntradaSchema.safeParse({ corpo: "oi", resposta_a: "abc" }).success).toBe(false);
    expect(mensagemEntradaSchema.safeParse({ corpo: "oi", resposta_a: ANA }).success).toBe(true);
  });
});

describe("quem a mensagem menciona", () => {
  const membros = [ANA, BRUNO, GERENTE];
  it("só membro desta empresa, sem o próprio autor", () => {
    const corpo = `${montarMencao({ id: BRUNO, nome: "Bruno" })} e ${montarMencao({ id: ANA, nome: "Ana" })} e ${montarMencao({ id: BIA, nome: "Bia da Beta" })}`;
    expect(mencionadosDoCorpo(corpo, membros, ANA)).toEqual([BRUNO]);
  });
  it("texto solto com @ não vira menção (só o autocompletar grava id)", () => {
    expect(mencionadosDoCorpo("fala com @bruno", membros, ANA)).toEqual([]);
  });
});

describe("as não lidas", () => {
  it("o marco é o ponto de leitura; sem ele, a entrada na empresa ou a criação do canal", () => {
    expect(marcoDeLeitura("2026-10-30T12:00:00Z", "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z")).toBe(
      "2026-10-30T12:00:00Z",
    );
    expect(marcoDeLeitura(null, "2026-03-01T00:00:00Z", "2026-02-01T00:00:00Z")).toBe("2026-03-01T00:00:00Z");
    expect(marcoDeLeitura(null, "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z")).toBe("2026-02-01T00:00:00Z");
  });

  it("conta mensagem e resposta depois do marco; a minha e a de canal fora da lista não contam", () => {
    const marcos = new Map([
      ["c1", "2026-10-30T10:00:00Z"],
      ["c2", "2026-10-30T10:00:00Z"],
    ]);
    const m = (canal_id: string, autor_id: string, created_at: string, mencionados: string[] = []) => ({
      canal_id,
      autor_id,
      created_at,
      mencionados,
    });
    const contagem = contarNaoLidas(
      [
        m("c1", BRUNO, "2026-10-30T11:00:00Z"),
        m("c1", BRUNO, "2026-10-30T11:01:00Z", [ANA]),
        m("c1", ANA, "2026-10-30T11:02:00Z"),
        m("c1", BRUNO, "2026-10-30T09:00:00Z"),
        m("c3", BRUNO, "2026-10-30T11:00:00Z"),
      ],
      marcos,
      ANA,
    );
    expect(contagem.get("c1")).toEqual({ nao_lidas: 2, mencoes: 1 });
    expect(contagem.get("c2")).toEqual({ nao_lidas: 0, mencoes: 0 });
    expect(contagem.has("c3")).toBe(false);
  });

  it("o resumo do fio conta as respostas e guarda a última", () => {
    const fios = resumoDosFios([
      { resposta_a: "r1", created_at: "2026-10-30T11:00:00Z" },
      { resposta_a: "r1", created_at: "2026-10-30T12:00:00Z" },
      { resposta_a: null, created_at: "2026-10-30T13:00:00Z" },
    ]);
    expect(fios.get("r1")).toEqual({ respostas: 2, ultima_resposta_em: "2026-10-30T12:00:00Z" });
    expect(fios.size).toBe(1);
  });

  it("o endereço do aviso abre o canal e o fio", () => {
    expect(enderecoDoChat("c1")).toBe("/app/equipe?canal=c1");
    expect(enderecoDoChat("c1", "m1")).toBe("/app/equipe?canal=c1&fio=m1");
  });
});

// ---------------------------------------------------------------------------
// As rotas contra um banco em memória
// ---------------------------------------------------------------------------

type Linha = Record<string, unknown>;
const banco: Record<string, Linha[]> = {};
let relogio = Date.parse("2026-10-30T12:00:00Z");
const agora = () => new Date((relogio += 1000)).toISOString();

/** Um construtor de consulta mínimo, com a semântica que as rotas usam. */
function consulta(tabela: string) {
  const filtros: Array<(l: Linha) => boolean> = [];
  let ordem: { coluna: string; asc: boolean } | null = null;
  let limite: number | null = null;
  let acao: { tipo: "select" | "insert" | "update" | "delete" | "upsert"; dados?: Linha; conflito?: string[] } = {
    tipo: "select",
  };
  let contar = false;
  let soCabeca = false;
  const linhas = () => (banco[tabela] ??= []);

  const executar = () => {
    if (acao.tipo === "insert") {
      const nova: Linha = { id: crypto.randomUUID(), created_at: agora(), ...acao.dados };
      if (tabela === "team_chat_messages") {
        nova.mencionados ??= [];
        nova.anexos ??= [];
      }
      if (tabela === "team_chat_channels") {
        nova.tipo ??= "canal";
        nova.pessoa_a ??= null;
        nova.pessoa_b ??= null;
        nova.arquivado_em ??= null;
        nova.descricao ??= null;
        // Os dois índices únicos: nome entre os canais ativos, par entre as diretas.
        const repetido =
          nova.tipo === "direta"
            ? linhas().some(
                (l) =>
                  l.organization_id === nova.organization_id &&
                  l.tipo === "direta" &&
                  l.pessoa_a === nova.pessoa_a &&
                  l.pessoa_b === nova.pessoa_b,
              )
            : linhas().some(
                (l) =>
                  l.organization_id === nova.organization_id &&
                  l.tipo === "canal" &&
                  l.nome === nova.nome &&
                  l.arquivado_em === null,
              );
        if (repetido) return { data: null, error: { code: "23505", message: "dup" } };
      }
      linhas().push(nova);
      return { data: [nova], error: null };
    }
    if (acao.tipo === "upsert") {
      const chave = acao.conflito ?? [];
      const existente = linhas().find((l) => chave.every((c) => l[c] === acao.dados![c]));
      if (existente) Object.assign(existente, acao.dados);
      else linhas().push({ ...acao.dados });
      return { data: null, error: null };
    }
    let achadas = linhas().filter((l) => filtros.every((f) => f(l)));
    if (acao.tipo === "update") {
      achadas.forEach((l) => Object.assign(l, acao.dados));
      return { data: achadas, error: null };
    }
    if (ordem) {
      const { coluna, asc } = ordem;
      achadas = [...achadas].sort((a, b) => (String(a[coluna]) < String(b[coluna]) ? -1 : 1) * (asc ? 1 : -1));
    }
    const total = achadas.length;
    if (limite !== null) achadas = achadas.slice(0, limite);
    return { data: soCabeca ? null : achadas, error: null, count: contar ? total : null };
  };

  const b: Record<string, unknown> = {
    select: (_c?: string, opts?: { count?: string; head?: boolean }) => {
      if (opts?.count) contar = true;
      if (opts?.head) soCabeca = true;
      return b;
    },
    insert: (dados: Linha) => ((acao = { tipo: "insert", dados }), b),
    update: (dados: Linha) => ((acao = { tipo: "update", dados }), b),
    upsert: (dados: Linha, opts: { onConflict: string }) => (
      (acao = { tipo: "upsert", dados, conflito: opts.onConflict.split(",") }), b
    ),
    eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), b),
    neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), b),
    is: (c: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) === v), b),
    not: (c: string, _op: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) !== v), b),
    in: (c: string, vs: unknown[]) => (filtros.push((l) => vs.includes(l[c])), b),
    gt: (c: string, v: string) => (filtros.push((l) => String(l[c]) > v), b),
    lt: (c: string, v: string) => (filtros.push((l) => String(l[c]) < v), b),
    order: (coluna: string, o?: { ascending?: boolean }) => ((ordem = { coluna, asc: o?.ascending !== false }), b),
    limit: (n: number) => ((limite = n), b),
    maybeSingle: async () => {
      const r = executar();
      const d = r.data as Linha[] | null;
      return { data: d?.[0] ?? null, error: r.error };
    },
    single: async () => {
      const r = executar();
      const d = r.data as Linha[] | null;
      return { data: d?.[0] ?? null, error: r.error ?? (d?.[0] ? null : { message: "nada" }) };
    },
    then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(executar()).then(ok, erro),
  };
  return b;
}

let sessao: { userId: string; orgId: string; role: string } = { userId: ANA, orgId: ALFA, role: "agent" };
const push = vi.fn(async (..._args: unknown[]) => ({ sent: 1, gone: 0 }));

vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: { id: sessao.userId, idioma: "pt-BR", full_name: `Pessoa ${sessao.userId.slice(0, 1)}` },
    org: { orgId: sessao.orgId, role: sessao.role },
  }),
}));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/notifications/web_push", () => ({ enviarPushAoUsuario: (...a: unknown[]) => push(...a) }));
const arquivosDoBucket = new Map<string, Uint8Array>();
const armazenamento = {
  from: () => ({
    upload: async (caminho: string, bytes: Uint8Array) => (arquivosDoBucket.set(caminho, bytes), { error: null }),
    download: async (caminho: string) => {
      const bytes = arquivosDoBucket.get(caminho);
      return bytes
        ? { data: new Blob([bytes as Uint8Array<ArrayBuffer>]), error: null }
        : { data: null, error: { message: "nada" } };
    },
    remove: async (caminhos: string[]) => (caminhos.forEach((c) => arquivosDoBucket.delete(c)), { error: null }),
  }),
};
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: consulta, storage: armazenamento }) }));

const canaisRota = await import("@/app/api/v1/chat-da-equipe/canais/route");
const canalRota = await import("@/app/api/v1/chat-da-equipe/canais/[id]/route");
const mensagensRota = await import("@/app/api/v1/chat-da-equipe/canais/[id]/mensagens/route");
const lidoRota = await import("@/app/api/v1/chat-da-equipe/canais/[id]/lido/route");
const fioRota = await import("@/app/api/v1/chat-da-equipe/mensagens/[id]/fio/route");
const naoLidasRota = await import("@/app/api/v1/chat-da-equipe/nao-lidas/route");
const diretasRota = await import("@/app/api/v1/chat-da-equipe/diretas/route");
const mensagemRota = await import("@/app/api/v1/chat-da-equipe/mensagens/[id]/route");
const anexosRota = await import("@/app/api/v1/chat-da-equipe/canais/[id]/anexos/route");
const baixarRota = await import("@/app/api/v1/chat-da-equipe/mensagens/[id]/anexos/[n]/route");

const URL_BASE = "http://teste.local/api/v1/chat-da-equipe";
const pedido = (caminho: string, corpo?: unknown, metodo = corpo === undefined ? "GET" : "POST") =>
  new NextRequest(`${URL_BASE}${caminho}`, {
    method: metodo,
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo), headers: { "content-type": "application/json" } }),
  });
const comId = (id: string) => ({ params: Promise.resolve({ id }) });
const como = (userId: string, orgId: string, role = "agent") => {
  sessao = { userId, orgId, role };
};
// O corpo de cada rota é lido como dado solto: o teste confere campo a campo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Solto = any;
async function json(res: Response) {
  return { status: res.status, body: (await res.json()) as { data: Solto } };
}

beforeEach(() => {
  for (const t of Object.keys(banco)) delete banco[t];
  banco.user_organizations = [
    { organization_id: ALFA, user_id: ANA, role: "agent", revoked_at: null, created_at: "2026-01-01T00:00:00Z" },
    { organization_id: ALFA, user_id: BRUNO, role: "agent", revoked_at: null, created_at: "2026-01-01T00:00:00Z" },
    { organization_id: ALFA, user_id: GERENTE, role: "manager", revoked_at: null, created_at: "2026-01-01T00:00:00Z" },
    { organization_id: BETA, user_id: BIA, role: "agent", revoked_at: null, created_at: "2026-01-01T00:00:00Z" },
  ];
  push.mockClear();
  arquivosDoBucket.clear();
});

async function canalDaAlfa(nome = "vendas") {
  como(ANA, ALFA);
  const r = await json(await canaisRota.POST(pedido("/canais", { nome })));
  expect(r.status).toBe(201);
  return r.body.data.id as string;
}

describe("canais por empresa", () => {
  it("a primeira visita cria o #geral; criar com nome repetido dá 409", async () => {
    como(ANA, ALFA);
    const lista = await json(await canaisRota.GET(pedido("/canais")));
    expect(lista.body.data.canais.map((c: { nome: string }) => c.nome)).toEqual(["geral"]);
    expect((await canaisRota.POST(pedido("/canais", { nome: "#Geral" }))).status).toBe(409);
  });

  it("arquivar: o autor e o gerente podem, outro atendente não; arquivado não recebe mensagem", async () => {
    const id = await canalDaAlfa();
    como(BRUNO, ALFA);
    expect((await canalRota.PATCH(pedido(`/canais/${id}`, { arquivado: true }, "PATCH"), comId(id))).status).toBe(403);
    como(GERENTE, ALFA, "manager");
    expect((await canalRota.PATCH(pedido(`/canais/${id}`, { arquivado: true }, "PATCH"), comId(id))).status).toBe(200);
    como(ANA, ALFA);
    const lista = await json(await canaisRota.GET(pedido("/canais?arquivados=1")));
    expect(lista.body.data.canais.map((c: { nome: string }) => c.nome)).not.toContain("vendas");
    expect(lista.body.data.arquivados.map((c: { nome: string }) => c.nome)).toEqual(["vendas"]);
    expect((await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "oi" }), comId(id))).status).toBe(409);
    expect((await canalRota.PATCH(pedido(`/canais/${id}`, { arquivado: false }, "PATCH"), comId(id))).status).toBe(200);
    expect((await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "oi" }), comId(id))).status).toBe(201);
  });
});

describe("mensagens, fio e menção", () => {
  it("resposta vai para o fio; resposta a resposta cai no mesmo fio", async () => {
    const id = await canalDaAlfa();
    const raiz = await json(await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "cliente X?" }), comId(id)));
    const r1 = await json(
      await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "já liguei", resposta_a: raiz.body.data.id }), comId(id)),
    );
    const r2 = await json(
      await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "ok", resposta_a: r1.body.data.id }), comId(id)),
    );
    expect(r2.body.data.resposta_a).toBe(raiz.body.data.id);

    const canal = await json(await mensagensRota.GET(pedido(`/canais/${id}/mensagens`), comId(id)));
    expect(canal.body.data.mensagens).toHaveLength(1);
    expect(canal.body.data.mensagens[0].respostas).toBe(2);

    const fio = await json(await fioRota.GET(pedido(`/mensagens/${r1.body.data.id}/fio`), comId(r1.body.data.id)));
    expect(fio.body.data.mensagem.id).toBe(raiz.body.data.id);
    expect(fio.body.data.respostas.map((r: { corpo: string }) => r.corpo)).toEqual(["já liguei", "ok"]);
  });

  it("a menção grava só o colega desta empresa e avisa só ele no celular", async () => {
    const id = await canalDaAlfa();
    const corpo = `${montarMencao({ id: BRUNO, nome: "Bruno" })} vê com ${montarMencao({ id: BIA, nome: "Bia" })}`;
    const r = await json(await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo }), comId(id)));
    expect(r.body.data.mencionados).toEqual([BRUNO]);
    await Promise.resolve();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]?.[0]).toBe(ALFA);
    expect(push.mock.calls[0]?.[1]).toBe(BRUNO);
    expect((push.mock.calls[0]?.[2] as { href: string }).href).toBe(`/app/equipe?canal=${id}`);
  });

  it("não lidas: o colega vê 2 e a menção; depois de ler, zero; o autor nunca conta a própria", async () => {
    const id = await canalDaAlfa();
    await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "um" }), comId(id));
    await mensagensRota.POST(
      pedido(`/canais/${id}/mensagens`, { corpo: `${montarMencao({ id: BRUNO, nome: "Bruno" })} dois` }),
      comId(id),
    );
    expect((await json(await naoLidasRota.GET(pedido("/nao-lidas")))).body.data.total).toBe(0);

    como(BRUNO, ALFA);
    const antes = await json(await naoLidasRota.GET(pedido("/nao-lidas")));
    expect(antes.body.data.total).toBe(2);
    expect(antes.body.data.mencoes).toHaveLength(1);
    expect((await lidoRota.POST(pedido(`/canais/${id}/lido`, {}), comId(id))).status).toBe(200);
    const depois = await json(await naoLidasRota.GET(pedido("/nao-lidas")));
    expect(depois.body.data).toEqual({ total: 0, mencoes: [] });
  });
});

describe("⛔ isolamento: a Beta não alcança o chat da Alfa", () => {
  it("nem lista, nem lê, nem escreve, nem arquiva, nem abre fio, nem marca como lido", async () => {
    const id = await canalDaAlfa();
    const msg = await json(await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "segredo da Alfa" }), comId(id)));

    como(BIA, BETA);
    const lista = await json(await canaisRota.GET(pedido("/canais?arquivados=1")));
    expect(lista.body.data.canais.map((c: { id: string }) => c.id)).not.toContain(id);
    expect(lista.body.data.canais.map((c: { nome: string }) => c.nome)).toEqual(["geral"]);
    expect((await mensagensRota.GET(pedido(`/canais/${id}/mensagens`), comId(id))).status).toBe(404);
    expect((await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "invadi" }), comId(id))).status).toBe(404);
    expect((await canalRota.PATCH(pedido(`/canais/${id}`, { arquivado: true }, "PATCH"), comId(id))).status).toBe(404);
    expect((await lidoRota.POST(pedido(`/canais/${id}/lido`, {}), comId(id))).status).toBe(404);
    const mid = msg.body.data.id as string;
    expect((await fioRota.GET(pedido(`/mensagens/${mid}/fio`), comId(mid))).status).toBe(404);
    expect((await json(await naoLidasRota.GET(pedido("/nao-lidas")))).body.data.total).toBe(0);

    // Responder no fio da Alfa a partir de um canal da Beta também não passa.
    const geralDaBeta = lista.body.data.canais[0].id as string;
    expect(
      (await mensagensRota.POST(pedido(`/canais/${geralDaBeta}/mensagens`, { corpo: "x", resposta_a: mid }), comId(geralDaBeta)))
        .status,
    ).toBe(404);
    expect(banco.team_chat_messages?.filter((m) => m.organization_id === BETA)).toHaveLength(0);
  });

  it("toda consulta às tabelas do chat leva o organization_id da sessão", () => {
    const raiz = join(__dirname, "..", "..");
    const arquivos: string[] = [
      join(raiz, "lib/chat-da-equipe/servidor.ts"),
      join(raiz, "lib/chat-da-equipe/publicar.ts"),
    ];
    const andar = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        const p = join(dir, nome);
        if (statSync(p).isDirectory()) andar(p);
        else if (nome.endsWith(".ts")) arquivos.push(p);
      }
    };
    andar(join(raiz, "app/api/v1/chat-da-equipe"));
    let consultas = 0;
    for (const arquivo of arquivos) {
      const fonte = readFileSync(arquivo, "utf8");
      for (const trecho of fonte.split('.from("team_chat_').slice(1)) {
        consultas += 1;
        const cadeia = trecho.slice(0, trecho.indexOf(";"));
        expect(cadeia, `${arquivo}: consulta sem organization_id`).toMatch(/organization_id/);
      }
    }
    expect(consultas).toBeGreaterThan(10);
  });
});

describe("o banco: migration 9907 × baseline", () => {
  it("o corpo da migration está no baseline, sem diferença", () => {
    const raiz = join(__dirname, "..", "..");
    const migration = readFileSync(join(raiz, "supabase/migrations/20261030130000_9907_chat_da_equipe.sql"), "utf8");
    const baseline = readFileSync(join(raiz, "supabase/baseline.sql"), "utf8");
    expect(migration.startsWith("-- manifest: ")).toBe(true);
    expect(baseline.includes(migration.split("\n").slice(2).join("\n"))).toBe(true);
  });

  it("as três tabelas são server-only: RLS ligada e só o service_role com grant", () => {
    const raiz = join(__dirname, "..", "..");
    const migration = readFileSync(join(raiz, "supabase/migrations/20261030130000_9907_chat_da_equipe.sql"), "utf8");
    for (const tabela of ["team_chat_channels", "team_chat_messages", "team_chat_reads"]) {
      expect(migration).toContain(`alter table public.${tabela} enable row level security;`);
      expect(migration).toContain(`revoke all on table public.${tabela} from anon, authenticated, service_role;`);
      expect(migration).not.toMatch(new RegExp(`grant [^;]* on table public\\.${tabela} to [^;]*authenticated`));
    }
  });
});

// ---------------------------------------------------------------------------
// Conversa direta (migration 9908)
// ---------------------------------------------------------------------------

describe("a conversa direta: regras", () => {
  it("o par fica em ordem, então a mesma dupla é uma conversa só", () => {
    expect(parDaDireta(BRUNO, ANA)).toEqual(parDaDireta(ANA, BRUNO));
    expect(parDaDireta(BRUNO, ANA)).toEqual({ pessoa_a: ANA, pessoa_b: BRUNO });
  });

  it("só as duas pessoas enxergam; canal da equipe todo mundo enxerga", () => {
    const direta = { tipo: "direta" as const, pessoa_a: ANA, pessoa_b: BRUNO };
    expect(enxergaCanal(direta, ANA)).toBe(true);
    expect(enxergaCanal(direta, BRUNO)).toBe(true);
    expect(enxergaCanal(direta, GERENTE)).toBe(false);
    expect(enxergaCanal({ tipo: "canal", pessoa_a: null, pessoa_b: null }, GERENTE)).toBe(true);
    expect(outraPessoa(direta, ANA)).toBe(BRUNO);
    expect(outraPessoa(direta, BRUNO)).toBe(ANA);
  });
});

async function diretaAnaBruno() {
  como(ANA, ALFA);
  const r = await json(await diretasRota.POST(pedido("/diretas", { com: BRUNO })));
  expect(r.status).toBe(201);
  return r.body.data.id as string;
}

describe("a conversa direta: rotas", () => {
  it("abrir de novo, por qualquer um dos dois, devolve a mesma conversa", async () => {
    const id = await diretaAnaBruno();
    const deNovo = await json(await diretasRota.POST(pedido("/diretas", { com: BRUNO })));
    expect(deNovo.status).toBe(200);
    expect(deNovo.body.data.id).toBe(id);
    como(BRUNO, ALFA);
    const doOutroLado = await json(await diretasRota.POST(pedido("/diretas", { com: ANA })));
    expect(doOutroLado.body.data.id).toBe(id);
    expect(doOutroLado.body.data.com).toBe(ANA);
    expect(banco.team_chat_channels?.filter((c) => c.tipo === "direta")).toHaveLength(1);
  });

  it("⛔ consigo mesmo não abre; com quem não é da empresa dá 404", async () => {
    como(ANA, ALFA);
    expect((await diretasRota.POST(pedido("/diretas", { com: ANA }))).status).toBe(422);
    expect((await diretasRota.POST(pedido("/diretas", { com: BIA }))).status).toBe(404);
    expect((await diretasRota.POST(pedido("/diretas", { com: "nao-e-id" }))).status).toBe(422);
  });

  it("abrir a direta primeiro não impede o #geral de nascer, e a lista traz a direta com a outra pessoa", async () => {
    const id = await diretaAnaBruno();
    const lista = await json(await canaisRota.GET(pedido("/canais")));
    const canais = lista.body.data.canais as Array<{ id: string; tipo: string; nome: string | null; com: string | null }>;
    expect(canais.filter((c) => c.tipo === "canal").map((c) => c.nome)).toEqual(["geral"]);
    expect(canais.find((c) => c.id === id)).toMatchObject({ tipo: "direta", nome: null, com: BRUNO });
  });

  it("toda mensagem avisa a outra pessoa; o @ só alcança quem está na conversa", async () => {
    const id = await diretaAnaBruno();
    const corpo = `oi ${montarMencao({ id: GERENTE, nome: "Gerente" })}`;
    const r = await json(await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo }), comId(id)));
    expect(r.status).toBe(201);
    expect(r.body.data.mencionados).toEqual([]);
    await Promise.resolve();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]?.[1]).toBe(BRUNO);
    expect((push.mock.calls[0]?.[2] as { href: string }).href).toBe(`/app/equipe?canal=${id}`);

    como(BRUNO, ALFA);
    const naoLidas = await json(await naoLidasRota.GET(pedido("/nao-lidas")));
    expect(naoLidas.body.data.total).toBe(1);
    expect(naoLidas.body.data.mencoes).toHaveLength(1);
    expect(naoLidas.body.data.mencoes[0]).toMatchObject({ canal_id: id, direta: true });
    expect((await lidoRota.POST(pedido(`/canais/${id}/lido`, {}), comId(id))).status).toBe(200);
    expect((await json(await naoLidasRota.GET(pedido("/nao-lidas")))).body.data.total).toBe(0);
  });

  it("⛔ conversa direta não se arquiva", async () => {
    const id = await diretaAnaBruno();
    como(GERENTE, ALFA, "manager");
    // Nem o gerente: para ele a conversa nem existe.
    expect((await canalRota.PATCH(pedido(`/canais/${id}`, { arquivado: true }, "PATCH"), comId(id))).status).toBe(404);
    como(ANA, ALFA);
    expect((await canalRota.PATCH(pedido(`/canais/${id}`, { arquivado: true }, "PATCH"), comId(id))).status).toBe(422);
  });
});

describe("⛔ isolamento da conversa direta: o terceiro da Alfa e a Beta não alcançam", () => {
  for (const [quem, userId, orgId] of [
    ["o gerente da mesma empresa", GERENTE, ALFA],
    ["a Bia, da Beta", BIA, BETA],
  ] as const) {
    it(`${quem}: nem lista, nem lê, nem escreve, nem abre o fio, nem marca como lido`, async () => {
      const id = await diretaAnaBruno();
      const msg = await json(
        await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "só entre nós" }), comId(id)),
      );
      const mid = msg.body.data.id as string;

      como(userId, orgId, userId === GERENTE ? "manager" : "agent");
      const lista = await json(await canaisRota.GET(pedido("/canais?arquivados=1")));
      expect(lista.body.data.canais.map((c: { id: string }) => c.id)).not.toContain(id);
      expect(lista.body.data.arquivados.map((c: { id: string }) => c.id)).not.toContain(id);
      expect((await mensagensRota.GET(pedido(`/canais/${id}/mensagens`), comId(id))).status).toBe(404);
      expect((await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "entrei" }), comId(id))).status).toBe(
        404,
      );
      expect((await lidoRota.POST(pedido(`/canais/${id}/lido`, {}), comId(id))).status).toBe(404);
      expect((await fioRota.GET(pedido(`/mensagens/${mid}/fio`), comId(mid))).status).toBe(404);
      expect((await json(await naoLidasRota.GET(pedido("/nao-lidas")))).body.data.total).toBe(0);
      expect(banco.team_chat_messages?.filter((m) => m.canal_id === id)).toHaveLength(1);
    });
  }
});

describe("o banco: migration 9908 × baseline", () => {
  it("o corpo da migration está no baseline, e o bucket da foto nasce privado", () => {
    const raiz = join(__dirname, "..", "..");
    const migration = readFileSync(
      join(raiz, "supabase/migrations/20261030160000_9908_conversa_direta_e_foto_da_equipe.sql"),
      "utf8",
    );
    const baseline = readFileSync(join(raiz, "supabase/baseline.sql"), "utf8");
    expect(migration.startsWith("-- manifest: ")).toBe(true);
    expect(baseline.includes(migration.split("\n").slice(2).join("\n"))).toBe(true);
    expect(migration).toContain("values ('team-photos', 'team-photos', false, 2097152");
    expect(migration).not.toMatch(/create policy/i);
  });
});

// ---------------------------------------------------------------------------
// Editar, apagar e anexar (migration 9909)
// ---------------------------------------------------------------------------

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n");
const HTML = new TextEncoder().encode("<html><script>alert(1)</script></html>");

describe("editar, apagar e anexar: regras", () => {
  it("o tipo sai dos bytes: imagem e PDF reconhecidos, o resto vira .bin", () => {
    expect(tipoDoAnexo(PNG)).toEqual({ tipo: "image/png", ext: "png", imagem: true });
    expect(tipoDoAnexo(PDF)).toEqual({ tipo: "application/pdf", ext: "pdf", imagem: false });
    expect(tipoDoAnexo(HTML)).toEqual({ tipo: "application/octet-stream", ext: "bin", imagem: false });
  });

  it("o nome perde pasta e caractere perigoso; o caminho só vale nesta empresa e neste canal", () => {
    expect(nomeSeguroDoArquivo("../../etc/pass<wd>.txt")).toBe("passwd.txt");
    expect(nomeSeguroDoArquivo("")).toBe("arquivo");
    const caminho = `${ALFA}/c1/0f0f0f0f-0000-4000-8000-000000000001.png`;
    expect(anexoPertenceAoCanal(caminho, ALFA, "c1")).toBe(true);
    expect(anexoPertenceAoCanal(caminho, BETA, "c1")).toBe(false);
    expect(anexoPertenceAoCanal(`${ALFA}/c1/../c2/x.png`, ALFA, "c1")).toBe(false);
  });

  it("só o autor edita; o autor ou o gerente apaga; apagada não se mexe mais", () => {
    const m = { autor_id: ANA, apagada_em: null };
    expect(podeEditar(m, ANA)).toBe(true);
    expect(podeEditar(m, BRUNO)).toBe(false);
    expect(podeApagar(m, BRUNO, false)).toBe(false);
    expect(podeApagar(m, GERENTE, true)).toBe(true);
    expect(podeEditar({ ...m, apagada_em: "2026-10-30T12:00:00Z" }, ANA)).toBe(false);
    expect(podeApagar({ ...m, apagada_em: "2026-10-30T12:00:00Z" }, GERENTE, true)).toBe(false);
  });

  it("a tela nunca recebe o caminho; mensagem apagada sai sem texto, menção e anexo", () => {
    const guardada = {
      corpo: "segredo",
      mencionados: [BRUNO],
      anexos: [{ caminho: `${ALFA}/c1/x.png`, nome: "a.png", tipo: "image/png", tamanho: 10 }],
    };
    expect(mensagemParaTela({ ...guardada, apagada_em: null }).anexos).toEqual([
      { nome: "a.png", tipo: "image/png", tamanho: 10, imagem: true },
    ]);
    expect(mensagemParaTela({ ...guardada, apagada_em: "2026-10-30T12:00:00Z" })).toMatchObject({
      corpo: "",
      mencionados: [],
      anexos: [],
    });
  });
});

const comMensagem = (id: string) => ({ params: Promise.resolve({ id }) });
const comAnexo = (id: string, n: number) => ({ params: Promise.resolve({ id, n: String(n) }) });
function anexar(canalId: string, arquivos: Array<{ bytes: Uint8Array; nome: string }>, corpo = "", resposta?: string) {
  const form = new FormData();
  for (const a of arquivos) form.append("file", new File([a.bytes as Uint8Array<ArrayBuffer>], a.nome));
  form.append("corpo", corpo);
  if (resposta) form.append("resposta_a", resposta);
  return anexosRota.POST(new NextRequest(`${URL_BASE}/canais/${canalId}/anexos`, { method: "POST", body: form }), comId(canalId));
}
const editar = (id: string, corpo: string) =>
  mensagemRota.PATCH(pedido(`/mensagens/${id}`, { corpo }, "PATCH"), comMensagem(id));
const apagar = (id: string) => mensagemRota.DELETE(pedido(`/mensagens/${id}`, undefined, "DELETE"), comMensagem(id));
const baixar = (id: string, n: number) => baixarRota.GET(pedido(`/mensagens/${id}/anexos/${n}`), comAnexo(id, n));

describe("editar e apagar: rotas", () => {
  it("o autor edita (fica 'editada' e a menção é recalculada); colega e gerente não editam a dele", async () => {
    const id = await canalDaAlfa();
    const m = await json(await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "rascunho" }), comId(id)));
    const mid = m.body.data.id as string;
    const corpo = `agora com ${montarMencao({ id: BRUNO, nome: "Bruno" })}`;
    const r = await json(await editar(mid, corpo));
    expect(r.status).toBe(200);
    expect(r.body.data.editada_em).toBeTruthy();
    expect(r.body.data.mencionados).toEqual([BRUNO]);
    expect((await editar(mid, "")).status).toBe(422);
    como(BRUNO, ALFA);
    expect((await editar(mid, "invadi")).status).toBe(403);
    como(GERENTE, ALFA, "manager");
    expect((await editar(mid, "invadi")).status).toBe(403);
  });

  it("apagar vira 'mensagem apagada', o fio continua e a contagem ignora; colega não apaga a dos outros, gerente apaga", async () => {
    const id = await canalDaAlfa();
    const raiz = await json(await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "raiz" }), comId(id)));
    const rid = raiz.body.data.id as string;
    como(BRUNO, ALFA);
    const resp = await json(
      await mensagensRota.POST(pedido(`/canais/${id}/mensagens`, { corpo: "resposta", resposta_a: rid }), comId(id)),
    );
    expect((await apagar(rid)).status).toBe(403);
    como(ANA, ALFA);
    expect((await apagar(rid)).status).toBe(200);

    const fio = await json(await fioRota.GET(pedido(`/mensagens/${rid}/fio`), comId(rid)));
    expect(fio.body.data.mensagem).toMatchObject({ corpo: "", anexos: [] });
    expect(fio.body.data.mensagem.apagada_em).toBeTruthy();
    expect(fio.body.data.respostas.map((r: { corpo: string }) => r.corpo)).toEqual(["resposta"]);
    expect((await editar(rid, "volta")).status).toBe(403);

    como(GERENTE, ALFA, "manager");
    expect((await apagar(resp.body.data.id)).status).toBe(200);
    expect((await json(await naoLidasRota.GET(pedido("/nao-lidas")))).body.data.total).toBe(0);
  });
});

describe("anexos: rotas", () => {
  it("imagem, PDF e arquivo comum sobem; imagem abre, o resto baixa; a tela não vê o caminho", async () => {
    const id = await canalDaAlfa();
    const r = await json(
      await anexar(id, [
        { bytes: PNG, nome: "foto.png" },
        { bytes: PDF, nome: "proposta.pdf" },
        { bytes: HTML, nome: "pagina.html" },
      ]),
    );
    expect(r.status).toBe(201);
    expect(r.body.data.corpo).toBe("");
    expect(r.body.data.anexos.map((a: { tipo: string; imagem: boolean }) => [a.tipo, a.imagem])).toEqual([
      ["image/png", true],
      ["application/pdf", false],
      ["application/octet-stream", false],
    ]);
    expect(JSON.stringify(r.body.data.anexos)).not.toContain("caminho");
    expect(JSON.stringify(r.body.data.anexos)).not.toContain(ALFA);
    expect([...arquivosDoBucket.keys()].every((c) => c.startsWith(`${ALFA}/${id}/`))).toBe(true);
    expect([...arquivosDoBucket.keys()].some((c) => c.endsWith(".bin"))).toBe(true);

    const mid = r.body.data.id as string;
    const img = await baixar(mid, 0);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(img.headers.get("content-disposition")).toMatch(/^inline/);
    const html = await baixar(mid, 2);
    expect(html.headers.get("content-type")).toBe("application/octet-stream");
    expect(html.headers.get("content-disposition")).toMatch(/^attachment/);
    expect(html.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await baixar(mid, 9)).status).toBe(404);
  });

  it("⛔ mais de 5 arquivos ou acima de 10 MB é recusado, e nada sobe", async () => {
    const id = await canalDaAlfa();
    const seis = Array.from({ length: 6 }, (_, i) => ({ bytes: PNG, nome: `f${i}.png` }));
    expect((await anexar(id, seis)).status).toBe(422);
    const grande = new Uint8Array(10 * 1024 * 1024 + 1);
    expect((await anexar(id, [{ bytes: grande, nome: "grande.bin" }])).status).toBe(413);
    expect(arquivosDoBucket.size).toBe(0);
  });

  it("apagar a mensagem tira os arquivos do bucket e o link passa a dar 404", async () => {
    const id = await canalDaAlfa();
    const r = await json(await anexar(id, [{ bytes: PNG, nome: "foto.png" }], "olha"));
    const mid = r.body.data.id as string;
    expect(arquivosDoBucket.size).toBe(1);
    expect((await apagar(mid)).status).toBe(200);
    expect(arquivosDoBucket.size).toBe(0);
    expect((await baixar(mid, 0)).status).toBe(404);
  });
});

describe("⛔ isolamento de editar, apagar e anexo: a Beta e o terceiro da direta não alcançam", () => {
  it("a Bia, da Beta: não edita, não apaga, não baixa e não anexa no canal da Alfa", async () => {
    const id = await canalDaAlfa();
    const r = await json(await anexar(id, [{ bytes: PNG, nome: "foto.png" }], "da Alfa"));
    const mid = r.body.data.id as string;
    como(BIA, BETA);
    expect((await editar(mid, "invadi")).status).toBe(404);
    expect((await apagar(mid)).status).toBe(404);
    expect((await baixar(mid, 0)).status).toBe(404);
    expect((await anexar(id, [{ bytes: PNG, nome: "x.png" }])).status).toBe(404);
    expect(arquivosDoBucket.size).toBe(1);
  });

  it("o gerente da Alfa, fora da conversa direta: não baixa, não apaga e não anexa nela", async () => {
    const id = await diretaAnaBruno();
    const r = await json(await anexar(id, [{ bytes: PDF, nome: "contrato.pdf" }]));
    const mid = r.body.data.id as string;
    como(BRUNO, ALFA);
    expect((await baixar(mid, 0)).status).toBe(200);
    como(GERENTE, ALFA, "manager");
    expect((await baixar(mid, 0)).status).toBe(404);
    expect((await apagar(mid)).status).toBe(404);
    expect((await anexar(id, [{ bytes: PNG, nome: "x.png" }])).status).toBe(404);
  });
});
