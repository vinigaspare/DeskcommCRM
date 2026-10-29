// @vitest-environment node
import { describe, expect, it } from "vitest";

import { executarMacro, type ClienteDaMacro } from "@/lib/macros/executar";
import { comEtiqueta, lerMacros, macrosEntradaSchema, ordemDeExecucao, type Macro } from "@/lib/macros/regras";

/**
 * Nautilus: as macros da Inbox. Cada passo é o pedido que o clique à mão faria,
 * com a sessão de quem clicou; aqui se prova a ordem, a parada no erro e a rota
 * de cada passo, com um cliente falso que registra os pedidos.
 */

const CONVERSA = "11111111-1111-4111-8111-111111111111";
const CONTATO = "22222222-2222-4222-8222-222222222222";
const FUNIL = "33333333-3333-4333-8333-333333333333";
const ETAPA = "44444444-4444-4444-8444-444444444444";
const PESSOA = "55555555-5555-4555-8555-555555555555";

function macro(passos: Macro["passos"]): Macro {
  return { id: "66666666-6666-4666-8666-666666666666", nome: "Confirmar consulta", passos };
}

function clienteFalso(opts: { tags?: string[]; leads?: unknown[]; falharEm?: string } = {}) {
  const pedidos: string[] = [];
  const corpos: unknown[] = [];
  const registrar = (metodo: string, url: string, body?: unknown) => {
    pedidos.push(`${metodo} ${url}`);
    corpos.push(body);
    if (opts.falharEm && url.endsWith(opts.falharEm)) throw new Error("Esta conversa está com outro atendente.");
  };
  const api: ClienteDaMacro = {
    async get<T>(url: string) {
      registrar("GET", url);
      if (url.endsWith("/crm-summary")) return { data: { leads: opts.leads ?? [] } } as T;
      return { data: { tags: opts.tags ?? [] } } as T;
    },
    async post<T>(url: string, body?: unknown) {
      registrar("POST", url, body);
      return { data: {} } as T;
    },
    async patch<T>(url: string, body?: unknown) {
      registrar("PATCH", url, body);
      return { data: {} } as T;
    },
  };
  return { api, pedidos, corpos };
}

const conversa = { id: CONVERSA, contact_id: CONTATO, contato: { name: "Maria Souza" } };

describe("executarMacro", () => {
  it("roda cada passo pela rota de sempre, e encerrar vai por último", async () => {
    const { api, pedidos, corpos } = clienteFalso({
      tags: ["vip"],
      leads: [{ id: "L1", pipeline_id: FUNIL, status: "open", stage_id: "outra" }],
    });
    const r = await executarMacro(
      api,
      macro([
        { tipo: "encerrar" },
        { tipo: "mensagem", texto: "Oi {{primeiro_nome}}, sua consulta está confirmada" },
        { tipo: "nota", texto: "Confirmado pelo WhatsApp" },
        { tipo: "etiqueta", etiqueta: "confirmado" },
        { tipo: "etapa", pipeline_id: FUNIL, stage_id: ETAPA },
        { tipo: "transferir", user_id: PESSOA },
      ]),
      conversa,
    );
    expect(r).toEqual({ feitos: 6, total: 6, falha: null });
    expect(pedidos).toEqual([
      "POST /api/v1/messages",
      `POST /api/v1/conversations/${CONVERSA}/notes`,
      `GET /api/v1/conversations/${CONVERSA}`,
      `PATCH /api/v1/conversations/${CONVERSA}`,
      `GET /api/v1/contacts/${CONTATO}/crm-summary`,
      "POST /api/v1/leads/bulk",
      `POST /api/v1/conversations/${CONVERSA}/transfer`,
      `POST /api/v1/conversations/${CONVERSA}/close`,
    ]);
    expect(corpos[0]).toMatchObject({ body: "Oi Maria, sua consulta está confirmada", type: "text" });
    expect(corpos[3]).toEqual({ tags: ["vip", "confirmado"] });
    expect(corpos[5]).toEqual({ action: "move", lead_ids: ["L1"], params: { stage_id: ETAPA } });
  });

  it("⛔ para no primeiro passo que falhar e diz qual foi; o resto não roda", async () => {
    const { api, pedidos } = clienteFalso({ falharEm: "/transfer" });
    const r = await executarMacro(
      api,
      macro([
        { tipo: "nota", texto: "a" },
        { tipo: "transferir", user_id: PESSOA },
        { tipo: "encerrar" },
      ]),
      conversa,
    );
    expect(r.feitos).toBe(1);
    expect(r.falha?.passo.tipo).toBe("transferir");
    expect(r.falha?.erro).toBe("Esta conversa está com outro atendente.");
    expect(pedidos.some((p) => p.endsWith("/close"))).toBe(false);
  });

  it("sem negócio aberto no funil, o passo de etapa falha com o motivo", async () => {
    const { api } = clienteFalso({ leads: [{ id: "L1", pipeline_id: FUNIL, status: "won" }] });
    const r = await executarMacro(api, macro([{ tipo: "etapa", pipeline_id: FUNIL, stage_id: ETAPA }]), conversa);
    expect(r.falha?.erro).toBe("O contato não tem negócio aberto neste funil");
  });

  it("negócio já na etapa: nada a mover, e o passo conta como feito", async () => {
    const { api, pedidos } = clienteFalso({ leads: [{ id: "L1", pipeline_id: FUNIL, status: "open", stage_id: ETAPA }] });
    const r = await executarMacro(api, macro([{ tipo: "etapa", pipeline_id: FUNIL, stage_id: ETAPA }]), conversa);
    expect(r.falha).toBeNull();
    expect(pedidos).not.toContain("POST /api/v1/leads/bulk");
  });
});

describe("as regras", () => {
  it("etiqueta repetida (maiúscula ou não) não duplica", () => {
    expect(comEtiqueta(["VIP"], "vip")).toEqual(["VIP"]);
    expect(comEtiqueta([], " novo ")).toEqual(["novo"]);
  });

  it("ordemDeExecucao mantém a ordem e só empurra o encerrar", () => {
    const passos = ordemDeExecucao([{ tipo: "encerrar" }, { tipo: "nota", texto: "1" }, { tipo: "nota", texto: "2" }]);
    expect(passos.map((p) => (p.tipo === "nota" ? p.texto : p.tipo))).toEqual(["1", "2", "encerrar"]);
  });

  it("⛔ o cadastro recusa macro sem nome, sem passo, passo incompleto e encerrar duas vezes", () => {
    const base = { id: "66666666-6666-4666-8666-666666666666", nome: "X", passos: [{ tipo: "encerrar" }] };
    expect(macrosEntradaSchema.safeParse({ macros: [base] }).success).toBe(true);
    expect(macrosEntradaSchema.safeParse({ macros: [{ ...base, nome: " " }] }).success).toBe(false);
    expect(macrosEntradaSchema.safeParse({ macros: [{ ...base, passos: [] }] }).success).toBe(false);
    expect(macrosEntradaSchema.safeParse({ macros: [{ ...base, passos: [{ tipo: "mensagem" }] }] }).success).toBe(false);
    expect(
      macrosEntradaSchema.safeParse({ macros: [{ ...base, passos: [{ tipo: "encerrar" }, { tipo: "encerrar" }] }] }).success,
    ).toBe(false);
  });

  it("macro quebrada no banco some da lista, as boas ficam", () => {
    const boa = { id: "66666666-6666-4666-8666-666666666666", nome: "Boa", passos: [{ tipo: "encerrar" }] };
    expect(lerMacros({ macros: [boa, { nome: "sem id" }, "lixo"] })).toEqual([boa]);
    expect(lerMacros({ macros: "lixo" })).toEqual([]);
    expect(lerMacros(null)).toEqual([]);
  });
});
