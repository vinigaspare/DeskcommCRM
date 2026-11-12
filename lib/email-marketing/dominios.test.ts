import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O domínio de e-mail que não verifica não fica reservado (item 18 do lote 5).
 *
 * A reserva vale 7 dias; uma empresa tem no máximo 3 aguardando o DNS; o
 * domínio que não verificou pode ser removido; e o que uma campanha usa fica.
 * A conta Resend é um dublê: o que se mede é o que o CRM pede a ela e o que
 * sobra na tabela.
 */
const resend = vi.hoisted(() => ({
  criados: [] as string[],
  removidos: [] as string[],
  recusarRemocao: false,
}));

vi.mock("./resend", () => ({
  criarDominio: async (nome: string) => {
    resend.criados.push(nome);
    return {
      ok: true,
      jaExistia: false,
      dominio: { id: `re-${nome}`, nome, status: "not_started", regiao: "sa-east-1", registros: [] },
    };
  },
  lerDominio: async () => null,
  pedirVerificacao: async () => true,
  removerDominioNoResend: async (id: string) => {
    if (resend.recusarRemocao) return false;
    resend.removidos.push(id);
    return true;
  },
}));

import {
  conectarDominio,
  expirarDominiosPendentes,
  listarDominios,
  MAXIMO_DE_PENDENTES,
  removerDominio,
} from "./dominios";

type Linha = Record<string, unknown>;

/** Banco em memória com o pedaço do PostgREST que o módulo usa. */
function banco(tabelas: Record<string, Linha[]>) {
  const consulta = (nome: string, modo: "select" | "delete", opcoes?: { count?: string; head?: boolean }) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let limite = Infinity;
    const linhas = () => (tabelas[nome] ?? []).filter((l) => filtros.every((f) => f(l))).slice(0, limite);
    const resolver = () => {
      const achadas = linhas();
      if (modo === "delete") {
        tabelas[nome] = (tabelas[nome] ?? []).filter((l) => !achadas.includes(l));
        return { data: achadas.map((l) => ({ id: l.id })), error: null };
      }
      if (opcoes?.head) return { data: null, count: achadas.length, error: null };
      return { data: achadas, error: null };
    };
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
      neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), q),
      gt: (c: string, v: string) => (filtros.push((l) => String(l[c]) > v), q),
      lte: (c: string, v: string) => (filtros.push((l) => String(l[c]) <= v), q),
      order: () => q,
      limit: (n: number) => ((limite = n), q),
      maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
      single: async () => ({ data: linhas()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(ok(resolver())),
    };
    return q;
  };
  const admin = {
    from: (nome: string) => ({
      select: (_c?: string, opcoes?: { count?: string; head?: boolean }) => consulta(nome, "select", opcoes),
      delete: () => consulta(nome, "delete"),
      insert: (linha: Linha) => ({
        select: () => ({
          single: async () => {
            const nova = { id: `dom-${(tabelas[nome] ?? []).length + 1}`, created_at: new Date().toISOString(), ...linha };
            (tabelas[nome] ??= []).push(nova);
            return { data: nova, error: null };
          },
        }),
      }),
    }),
  };
  return admin as never;
}

const ORG_A = "org-a";
const ORG_B = "org-b";
const diasAtras = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

function dominio(extra: Linha): Linha {
  return {
    id: "dom-x",
    organization_id: ORG_A,
    dominio: "loja.com.br",
    resend_domain_id: "re-loja",
    status: "pending",
    registros: [],
    regiao: null,
    verificado_em: null,
    conferido_em: null,
    created_at: diasAtras(1),
    ...extra,
  };
}

const conectar = (admin: never, organizationId: string, nome = "loja.com.br") =>
  conectarDominio(admin, { organizationId, dominio: nome, userId: "u-1", ehAdminDaPlataforma: false });

beforeEach(() => {
  resend.criados.length = 0;
  resend.removidos.length = 0;
  resend.recusarRemocao = false;
});

describe("a reserva de outra empresa", () => {
  it("dentro do prazo, o nome continua de quem o cadastrou", async () => {
    const tabelas = { email_dominios: [dominio({ created_at: diasAtras(6) })], campaigns: [] };
    const r = await conectar(banco(tabelas), ORG_B);
    expect(r).toMatchObject({ ok: false, motivo: "de_outra_empresa" });
    expect(resend.removidos).toEqual([]);
  });

  it("vencida sem verificar, sai da conta e da tabela, e o domínio vai para quem pediu", async () => {
    const tabelas = { email_dominios: [dominio({ created_at: diasAtras(8) })], campaigns: [] };
    const r = await conectar(banco(tabelas), ORG_B);
    expect(r).toMatchObject({ ok: true });
    expect(resend.removidos).toEqual(["re-loja"]);
    expect(tabelas.email_dominios.map((d) => d.organization_id)).toEqual([ORG_B]);
  });

  it("verificada, nunca vence", async () => {
    const tabelas = {
      email_dominios: [dominio({ status: "verified", created_at: diasAtras(90), verificado_em: diasAtras(89) })],
      campaigns: [],
    };
    const r = await conectar(banco(tabelas), ORG_B);
    expect(r).toMatchObject({ ok: false, motivo: "de_outra_empresa" });
    expect(resend.removidos).toEqual([]);
  });
});

describe("o teto de pendentes por empresa", () => {
  it(`com ${MAXIMO_DE_PENDENTES} aguardando o DNS, o próximo é recusado sem chegar à conta`, async () => {
    const tabelas = {
      email_dominios: [1, 2, 3].map((i) => dominio({ id: `d${i}`, dominio: `p${i}.com.br`, resend_domain_id: `re-${i}` })),
      campaigns: [],
    };
    const r = await conectar(banco(tabelas), ORG_A, "nova.com.br");
    expect(r).toMatchObject({ ok: false, motivo: "limite_de_pendentes" });
    expect(resend.criados).toEqual([]);
  });

  it("controle: o verificado e o pendente vencido não contam no teto", async () => {
    const tabelas = {
      email_dominios: [
        dominio({ id: "d1", dominio: "p1.com.br", status: "verified" }),
        dominio({ id: "d2", dominio: "p2.com.br" }),
        dominio({ id: "d3", dominio: "p3.com.br", created_at: diasAtras(10) }),
      ],
      campaigns: [],
    };
    const r = await conectar(banco(tabelas), ORG_A, "nova.com.br");
    expect(r).toMatchObject({ ok: true });
    expect(resend.criados).toEqual(["nova.com.br"]);
  });
});

describe("remover pela tela", () => {
  it("o pendente sai da conta e da tabela", async () => {
    const tabelas = { email_dominios: [dominio({})], campaigns: [] };
    expect(await removerDominio(banco(tabelas), ORG_A, "dom-x")).toEqual({ ok: true, dominio: "loja.com.br" });
    expect(resend.removidos).toEqual(["re-loja"]);
    expect(tabelas.email_dominios).toEqual([]);
  });

  it("o verificado e o que uma campanha usa ficam", async () => {
    const verificado = { email_dominios: [dominio({ status: "verified" })], campaigns: [] };
    expect(await removerDominio(banco(verificado), ORG_A, "dom-x")).toMatchObject({ ok: false, motivo: "verificado" });

    const emUso = {
      email_dominios: [dominio({})],
      campaigns: [{ id: "camp-1", organization_id: ORG_A, email_dominio_id: "dom-x" }],
    };
    expect(await removerDominio(banco(emUso), ORG_A, "dom-x")).toMatchObject({ ok: false, motivo: "em_uso" });
    expect(emUso.email_dominios).toHaveLength(1);
    expect(resend.removidos).toEqual([]);
  });

  it("o domínio de outra empresa não é achado", async () => {
    const tabelas = { email_dominios: [dominio({})], campaigns: [] };
    expect(await removerDominio(banco(tabelas), ORG_B, "dom-x")).toMatchObject({ ok: false, motivo: "nao_encontrado" });
    expect(tabelas.email_dominios).toHaveLength(1);
  });

  it("se a conta recusa, a linha fica (o domínio não some da tela preso na conta)", async () => {
    resend.recusarRemocao = true;
    const tabelas = { email_dominios: [dominio({})], campaigns: [] };
    expect(await removerDominio(banco(tabelas), ORG_A, "dom-x")).toMatchObject({ ok: false, motivo: "recusado" });
    expect(tabelas.email_dominios).toHaveLength(1);
  });
});

describe("a varredura do prazo", () => {
  it("solta o vencido, mantém o que a campanha usa e não toca no dentro do prazo", async () => {
    const tabelas = {
      email_dominios: [
        dominio({ id: "vencido", dominio: "a.com.br", resend_domain_id: "re-a", created_at: diasAtras(8) }),
        dominio({ id: "em-uso", dominio: "b.com.br", resend_domain_id: "re-b", created_at: diasAtras(9) }),
        dominio({ id: "novo", dominio: "c.com.br", resend_domain_id: "re-c", created_at: diasAtras(2) }),
      ],
      campaigns: [{ id: "camp-1", organization_id: ORG_A, email_dominio_id: "em-uso" }],
    };
    const r = await expirarDominiosPendentes(banco(tabelas));
    expect(r.expirados).toEqual([{ id: "vencido", organizationId: ORG_A, dominio: "a.com.br" }]);
    expect(r.mantidos).toBe(1);
    expect(tabelas.email_dominios.map((d) => d.id).sort()).toEqual(["em-uso", "novo"]);
    expect(resend.removidos).toEqual(["re-a"]);
  });

  it("a lista da tela mostra o prazo do pendente e nenhum prazo no verificado", async () => {
    const criado = diasAtras(1);
    const tabelas = {
      email_dominios: [dominio({ id: "p", created_at: criado }), dominio({ id: "v", dominio: "v.com.br", status: "verified" })],
    };
    const lista = await listarDominios(banco(tabelas), ORG_A);
    const pendente = lista.find((d) => d.id === "p")!;
    expect(Date.parse(pendente.expira_em!) - Date.parse(criado)).toBe(7 * 86_400_000);
    expect(lista.find((d) => d.id === "v")!.expira_em).toBeNull();
  });
});
