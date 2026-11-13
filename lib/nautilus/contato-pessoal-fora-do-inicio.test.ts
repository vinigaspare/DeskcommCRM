// @vitest-environment node
/**
 * NEGÓCIO DE CONTATO PESSOAL FORA DO INÍCIO E DA BARRA DE PERGUNTA.
 *
 * O Início lista os negócios parados e a barra de pergunta manda ao modelo os
 * negócios recentes. As duas leituras são da sessão, e a RLS de `crm_leads`
 * deixa o negócio de contato pessoal legível para todo membro: quem o tira é a
 * própria leitura. A conversa de pessoal não entra aqui porque a RLS da
 * migration 9960 já a tira da sessão (medido em `tests/invariants/lote4-lgpd`).
 *
 * O dublê honra os filtros que a leitura usa, inclusive o `or=` (dois `or=`
 * somam com E, como no PostgREST), para que o teste prove o conjunto que volta
 * e não só a chamada. O controle é o negócio SEM contato, que precisa ficar.
 */
import { describe, expect, it } from "vitest";

import { carregarInicio } from "./inicio";
import { montarContextoDaPergunta } from "./pergunta";

const ORG = "fb600000-0000-4000-8000-000000000001";
const USER = "fb600000-0000-4000-8000-000000000002";
const PESSOAL = "fb600000-0000-4000-8000-000000000003";
const CLIENTE = "fb600000-0000-4000-8000-000000000004";

type Linha = Record<string, unknown>;
type Filtro = (l: Linha) => boolean;

/** Uma condição `col.op.valor` de dentro de um `or=`. */
function condicao(texto: string): Filtro {
  const m = /^([a-z_]+)\.(not\.in|is|lt|eq)\.(.*)$/.exec(texto);
  if (!m) throw new Error(`condição que o dublê não entende: ${texto}`);
  const [, col, op, valor] = m as unknown as [string, string, string, string];
  if (op === "is") return (l) => (valor === "null" ? l[col] == null : l[col] === valor);
  if (op === "lt") return (l) => l[col] != null && String(l[col]) < valor;
  if (op === "eq") return (l) => String(l[col]) === valor;
  const ids = valor.replace(/^\(|\)$/g, "").split(",");
  // `NOT (x = ANY(...))` do Postgres: nulo não passa.
  return (l) => l[col] != null && !ids.includes(String(l[col]));
}

/** Divide `a,b.not.in.(x,y),c` só nas vírgulas de fora dos parênteses. */
function partesDoOr(texto: string): string[] {
  const partes: string[] = [];
  let nivel = 0;
  let atual = "";
  for (const ch of texto) {
    if (ch === "(") nivel++;
    if (ch === ")") nivel--;
    if (ch === "," && nivel === 0) {
      partes.push(atual);
      atual = "";
    } else atual += ch;
  }
  partes.push(atual);
  return partes;
}

function banco(db: Record<string, Linha[]>) {
  function consulta(tabela: string) {
    const filtros: Filtro[] = [];
    let teto = Infinity;
    const linhas = () => (db[tabela] ?? []).filter((l) => filtros.every((f) => f(l))).slice(0, teto);
    const b: Record<string, unknown> = {
      select: () => b,
      order: () => b,
      limit: (n: number) => {
        teto = n;
        return b;
      },
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), b),
      neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), b),
      in: (c: string, v: unknown[]) => (filtros.push((l) => v.includes(l[c])), b),
      lt: (c: string, v: string) => (filtros.push((l) => l[c] != null && String(l[c]) < v), b),
      gte: (c: string, v: string) => (filtros.push((l) => l[c] != null && String(l[c]) >= v), b),
      or: (texto: string) => {
        const alternativas = partesDoOr(texto).map(condicao);
        filtros.push((l) => alternativas.some((f) => f(l)));
        return b;
      },
      maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) => {
        const data = linhas();
        return Promise.resolve({ data, count: data.length, error: null }).then(ok, falha);
      },
    };
    return b;
  }
  return { from: consulta } as never;
}

const agora = new Date("2026-11-12T15:00:00.000Z");
const antigo = "2026-11-01T12:00:00.000Z";

function dados(): Record<string, Linha[]> {
  return {
    contacts: [
      { id: PESSOAL, organization_id: ORG, is_personal: true },
      { id: CLIENTE, organization_id: ORG, is_personal: false },
    ],
    crm_leads: [
      { id: "lead-pessoal", organization_id: ORG, contact_id: PESSOAL, title: "Negócio da Mãe", status: "open", stage_changed_at: antigo, last_activity_at: null },
      { id: "lead-cliente", organization_id: ORG, contact_id: CLIENTE, title: "Negócio do cliente", status: "open", stage_changed_at: antigo, last_activity_at: null },
      { id: "lead-sem-contato", organization_id: ORG, contact_id: null, title: "Negócio sem contato", status: "open", stage_changed_at: antigo, last_activity_at: null },
    ],
  };
}

const ctx = { orgId: ORG, userId: USER, fuso: "America/Sao_Paulo", agora };

describe("Início: negócio de contato pessoal fora de parados", () => {
  it("lista o do cliente e o sem contato; o de pessoal não aparece nem conta", async () => {
    const d = await carregarInicio(banco(dados()), ctx);
    expect(d.parados.itens.map((p) => p.id).sort()).toEqual(["lead-cliente", "lead-sem-contato"]);
    expect(d.parados.total).toBe(2);
  });

  it("sem contato pessoal na empresa, a lista é a de sempre", async () => {
    const db = dados();
    db.contacts = db.contacts!.filter((c) => c.id !== PESSOAL);
    const d = await carregarInicio(banco(db), ctx);
    expect(d.parados.total).toBe(3);
  });
});

describe("Barra de pergunta: o negócio de pessoal não vai ao modelo", () => {
  it("nem em negócios nem em parados", async () => {
    const c = await montarContextoDaPergunta(banco(dados()), ctx);
    expect(c.negocios.map((n) => n.id).sort()).toEqual(["lead-cliente", "lead-sem-contato"]);
    expect(c.negocios_parados_ha_mais_de_3_dias.itens.map((p) => p.id)).not.toContain("lead-pessoal");
    expect(JSON.stringify(c)).not.toContain("Negócio da Mãe");
  });
});
