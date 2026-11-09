// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Chat do site: o visitante que chega a uma ficha que já existia não prova a
 * posse do telefone nem do e-mail (decisão do dono, migration 9949).
 *
 *   1. ele só vê as mensagens criadas a partir do segredo dele;
 *   2. o pedido de parar dele para só o chat do site: sem `is_blocked`, sem
 *      encerrar negócio nem demanda (o opt-out da ficha mora em `pos-entrada`,
 *      que não é chamado);
 *   3. o ramo por e-mail recusa ficha bloqueada e pessoal, como o do telefone.
 *
 * Controle: a ficha criada pelo próprio visitante segue como antes (vê a
 * conversa inteira, e o pedido de parar vai ao opt-out de sempre).
 *
 * O banco é um duble em memória: o que se prova aqui é a decisão do código,
 * filtro por filtro. As colunas novas são provadas no banco em
 * `tests/invariants/lote1-site.test.ts`.
 */

const efeitos = vi.hoisted(() => ({ posEntrada: vi.fn(async () => {}), audit: vi.fn(async () => {}) }));

vi.mock("@/lib/channels/pos-entrada", () => ({ aplicarEfeitosPosEntrada: efeitos.posEntrada }));
vi.mock("@/lib/audit", () => ({ audit: efeitos.audit }));
vi.mock("@/lib/channels/marcar-conversa", () => ({ marcarConversaComMensagem: vi.fn(async () => {}) }));
vi.mock("@/lib/channels/contato-por-telefone", () => ({
  encontrarContatoPorTelefoneComBloqueio: vi.fn(async (admin: { _db: Banco }, org: string, tel: string) => {
    const c = admin._db.contacts.find((x) => x.organization_id === org && x.phone_number === tel);
    return c
      ? { id: c.id, phone_number: c.phone_number, is_blocked: c.is_blocked, is_personal: c.is_personal }
      : null;
  }),
}));
vi.mock("@/lib/contacts/conflito-unico", () => ({
  encontrarContatoPorEmail: vi.fn(async (admin: { _db: Banco }, org: string, email: string) => {
    const c = admin._db.contacts.find((x) => x.organization_id === org && x.email === email);
    return c ? { id: c.id } : null;
  }),
}));

import { normalizePhoneBR } from "@/lib/channels/phone-variants";

import {
  abrirConversaDoVisitante,
  mensagensParaOWidget,
  receberMensagemDoVisitante,
  visitantePeloSegredo,
  type SessaoDoSite,
} from "./visitante";

type Linha = Record<string, unknown>;
interface Banco {
  contacts: Linha[];
  conversations: Linha[];
  site_chat_visitors: Linha[];
  messages: Linha[];
  [tabela: string]: Linha[];
}

const ORG = "f6000000-0000-4000-8000-000000000001";
const SESSAO = "f6000000-0000-4000-8000-000000000002";
const sessao: SessaoDoSite = {
  id: SESSAO,
  organizationId: ORG,
  config: { titulo: "t", boasVindas: "b", cor: "#112233" },
};

let relogio = Date.parse("2026-11-09T12:00:00.000Z");
const agora = () => new Date((relogio += 1000)).toISOString();
let seq = 0;
const novoId = () => `f6000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

type Filtro = (l: Linha) => boolean;

/** Um PostgREST de bolso: os filtros que `visitante.ts` e `parada.ts` usam, e só. */
function duble(db: Banco): SupabaseClient {
  function consulta(tabela: string) {
    const filtros: Filtro[] = [];
    let operacao: "select" | "insert" | "update" = "select";
    let carga: Linha | null = null;
    let limite: number | null = null;
    let ordem: string | null = null;
    const linhas = () => (db[tabela] ??= []);
    const executar = (): { data: unknown; error: unknown } => {
      if (operacao === "insert") {
        const nova: Linha = { id: novoId(), created_at: agora(), ...carga };
        if (tabela === "site_chat_visitors") nova.ficha_existente ??= false;
        if (tabela === "site_chat_visitors") nova.parado_em ??= null;
        linhas().push(nova);
        return { data: [nova], error: null };
      }
      let alvo = linhas().filter((l) => filtros.every((f) => f(l)));
      if (operacao === "update") {
        for (const l of alvo) Object.assign(l, carga);
        return { data: alvo, error: null };
      }
      if (ordem) alvo = [...alvo].sort((a, b) => String(a[ordem!]).localeCompare(String(b[ordem!])));
      if (limite !== null) alvo = alvo.slice(0, limite);
      return { data: alvo, error: null };
    };
    const q = {
      select: () => q,
      insert: (l: Linha) => ((operacao = "insert"), (carga = l), q),
      update: (l: Linha) => ((operacao = "update"), (carga = l), q),
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
      neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), q),
      is: (c: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) === v), q),
      not: (c: string, _op: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) !== v), q),
      gt: (c: string, v: string) => (filtros.push((l) => String(l[c]) > v), q),
      gte: (c: string, v: string) => (filtros.push((l) => String(l[c]) >= v), q),
      order: (c: string) => ((ordem = c), q),
      limit: (n: number) => ((limite = n), q),
      maybeSingle: async () => {
        const r = executar();
        return { data: (r.data as Linha[])[0] ?? null, error: r.error };
      },
      single: async () => {
        const r = executar();
        return { data: (r.data as Linha[])[0] ?? null, error: r.error };
      },
      then: (ok: (r: { data: unknown; error: unknown }) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve(executar()).then(ok, falha),
    };
    return q;
  }
  return {
    _db: db,
    from: consulta,
    rpc: async (_nome: string, args: { p_org: string; p_contact: string; p_session: string }) => {
      const achada = db.conversations.find(
        (c) => c.organization_id === args.p_org && c.contact_id === args.p_contact && c.channel_session_id === args.p_session,
      );
      if (achada) return { data: achada.id, error: null };
      const nova = { id: novoId(), organization_id: args.p_org, contact_id: args.p_contact, channel_session_id: args.p_session, channel: "whatsapp" };
      db.conversations.push(nova);
      return { data: nova.id, error: null };
    },
  } as unknown as SupabaseClient;
}

let db: Banco;
let admin: SupabaseClient;

function contato(extra: Partial<Linha>): Linha {
  const c = {
    id: novoId(),
    organization_id: ORG,
    name: "Ficha antiga",
    phone_number: null,
    email: null,
    is_blocked: false,
    is_personal: false,
    created_at: agora(),
    ...extra,
  };
  db.contacts.push(c);
  return c;
}

function mensagem(conversationId: string, extra: Partial<Linha>): void {
  const em = agora();
  db.messages.push({
    id: novoId(),
    organization_id: ORG,
    conversation_id: conversationId,
    direction: "outbound",
    type: "text",
    status: "sent",
    created_at: em,
    sent_at: em,
    ...extra,
  });
}

async function abrir(form: { nome: string; telefone: string; email?: string }) {
  const r = await abrirConversaDoVisitante(admin, sessao, form);
  if (!r.ok) return { r, visitante: null };
  return { r, visitante: (await visitantePeloSegredo(admin, sessao, r.segredo))! };
}

beforeEach(() => {
  db = { contacts: [], conversations: [], site_chat_visitors: [], messages: [] };
  admin = duble(db);
  efeitos.posEntrada.mockClear();
  efeitos.audit.mockClear();
});

describe("ficha que já existia, chegada pelo telefone, sem prova de posse", () => {
  it("o visitante só vê o que foi criado a partir do segredo dele", async () => {
    const antiga = contato({ phone_number: normalizePhoneBR("11988887777") });
    // A conversa do site da ficha já tinha história (a de outra pessoa, ou dela mesma).
    const conversaAntiga = novoId();
    db.conversations.push({ id: conversaAntiga, organization_id: ORG, contact_id: antiga.id, channel_session_id: SESSAO, channel: "site" });
    mensagem(conversaAntiga, { direction: "inbound", body: "historico do visitante anterior" });
    mensagem(conversaAntiga, { body: "resposta antiga da equipe" });

    const { r, visitante } = await abrir({ nome: "Outra pessoa", telefone: "(11) 98888-7777" });
    expect(r.ok).toBe(true);
    expect(visitante!.contactId).toBe(antiga.id);
    expect(visitante!.conversationId).toBe(conversaAntiga);
    expect(visitante!.semProvaDesde).not.toBeNull();

    mensagem(conversaAntiga, { body: "resposta nova da equipe" });
    const vistas = await mensagensParaOWidget(admin, visitante!, null);
    expect(vistas.map((m) => m.texto)).toEqual(["resposta nova da equipe"]);
  });

  it("o pedido de parar dele para só o chat do site: a ficha não bloqueia e o opt-out de sempre não roda", async () => {
    const antiga = contato({ phone_number: normalizePhoneBR("11988887777") });
    const { visitante } = await abrir({ nome: "Outra pessoa", telefone: "11988887777" });

    await receberMensagemDoVisitante(admin, visitante!, "parar");

    expect(efeitos.posEntrada).not.toHaveBeenCalled();
    expect(antiga.is_blocked).toBe(false);
    const linhas = db.site_chat_visitors.filter((v) => v.contact_id === antiga.id);
    expect(linhas.every((v) => v.parado_em !== null)).toBe(true);
    expect(efeitos.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "site_chat.visitor_stopped" }));
    // A mensagem fica gravada: a equipe vê o pedido.
    expect(db.messages.some((m) => m.body === "parar" && m.direction === "inbound")).toBe(true);
  });

  it("com o chat do site parado, a mensagem seguinte entra sem efeito e o formulário não abre de novo", async () => {
    contato({ phone_number: normalizePhoneBR("11988887777") });
    const { visitante } = await abrir({ nome: "Outra pessoa", telefone: "11988887777" });
    await receberMensagemDoVisitante(admin, visitante!, "parar");

    await receberMensagemDoVisitante(admin, visitante!, "oi de novo");
    expect(efeitos.posEntrada).not.toHaveBeenCalled();
    expect(db.messages.some((m) => m.body === "oi de novo")).toBe(true);

    const deNovo = await abrirConversaDoVisitante(admin, sessao, { nome: "x", telefone: "11988887777" });
    expect(deNovo).toEqual({ ok: false, motivo: "contato_bloqueado" });
  });

  it("mensagem comum dele segue para os efeitos de entrada", async () => {
    contato({ phone_number: normalizePhoneBR("11988887777") });
    const { visitante } = await abrir({ nome: "Outra pessoa", telefone: "11988887777" });
    await receberMensagemDoVisitante(admin, visitante!, "quero saber o preco");
    expect(efeitos.posEntrada).toHaveBeenCalledTimes(1);
  });
});

describe("o ramo por e-mail respeita bloqueio e contato pessoal", () => {
  it("ficha bloqueada achada pelo e-mail é recusada", async () => {
    contato({ email: "ana@exemplo.com", is_blocked: true });
    const r = await abrirConversaDoVisitante(admin, sessao, { nome: "Ana", telefone: "11977776666", email: "ana@exemplo.com" });
    expect(r).toEqual({ ok: false, motivo: "contato_bloqueado" });
    expect(db.site_chat_visitors).toHaveLength(0);
    expect(db.contacts).toHaveLength(1);
  });

  it("ficha pessoal achada pelo e-mail é recusada", async () => {
    contato({ email: "ana@exemplo.com", is_personal: true });
    const r = await abrirConversaDoVisitante(admin, sessao, { nome: "Ana", telefone: "11977776666", email: "ana@exemplo.com" });
    expect(r).toEqual({ ok: false, motivo: "contato_bloqueado" });
  });

  it("ficha livre achada pelo e-mail abre, marcada como sem prova", async () => {
    const antiga = contato({ email: "ana@exemplo.com" });
    const { r, visitante } = await abrir({ nome: "Ana", telefone: "11977776666", email: "ana@exemplo.com" });
    expect(r.ok).toBe(true);
    expect(visitante!.contactId).toBe(antiga.id);
    expect(visitante!.semProvaDesde).not.toBeNull();
  });
});

describe("controle: ficha criada pelo próprio visitante segue como antes", () => {
  it("nasce sem a marca, vê a conversa inteira e o pedido de parar vai ao opt-out de sempre", async () => {
    const { r, visitante } = await abrir({ nome: "Bia", telefone: "11966665555" });
    expect(r.ok).toBe(true);
    expect(db.contacts).toHaveLength(1);
    expect(db.site_chat_visitors[0]!.ficha_existente).toBe(false);
    expect(visitante!.semProvaDesde).toBeNull();

    // Linha anterior ao segredo na própria conversa: quem criou a ficha a vê.
    db.messages.push({
      id: novoId(),
      organization_id: ORG,
      conversation_id: visitante!.conversationId,
      direction: "outbound",
      type: "text",
      status: "sent",
      body: "boas-vindas",
      created_at: "2026-01-01T00:00:00.000Z",
      sent_at: "2026-01-01T00:00:00.000Z",
    });
    const vistas = await mensagensParaOWidget(admin, visitante!, null);
    expect(vistas.map((m) => m.texto)).toEqual(["boas-vindas"]);

    await receberMensagemDoVisitante(admin, visitante!, "parar");
    expect(efeitos.posEntrada).toHaveBeenCalledTimes(1);
    expect(db.site_chat_visitors[0]!.parado_em).toBeNull();
    expect(efeitos.audit).not.toHaveBeenCalled();
  });
});
