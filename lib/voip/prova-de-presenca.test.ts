import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as PodeLigar from "@/lib/voice/ligacao-ia/pode-ligar";
import type { ContextoParaLigar } from "@/lib/voice/ligacao-ia/pode-ligar";
import { JANELA_PADRAO } from "@/lib/voice/ligacao-ia/config";

/**
 * Quem liga de número que ninguém conferiu vira contato e negócio, mas o que
 * fala com o número sozinho espera a prova de presença (item 24 do lote 5,
 * decisão do dono): a mensagem das automações, a ligação da IA pedida por
 * automação ou recuperação, e o follow-up do gatilho "Lead criado".
 */
const estado = vi.hoisted(() => ({ contexto: null as unknown }));

vi.mock("@/lib/voice/ligacao-ia/pode-ligar", async (original) => ({
  ...(await original<typeof PodeLigar>()),
  carregarContextoParaLigar: async () => estado.contexto,
}));

import { getAction } from "@/lib/automation/actions";
import "@/lib/automation/actions/send-whatsapp";
import { aplicaGatilhoDeLead, type GatilhoLeadDeps } from "@/lib/followup/gatilho-lead";
import { pedirLigacaoDaIa } from "@/lib/voice/ligacao-ia/pedir";

import {
  contatoProvouPresenca,
  faltaProvaDePresenca,
  nasceuDeLigacaoRecebida,
  transcricaoTemFalaDoContato,
} from "./prova-de-presenca";

type Linha = Record<string, unknown>;

function banco(tabelas: Record<string, Linha[]>) {
  const consultas: string[] = [];
  const from = (nome: string) => {
    consultas.push(nome);
    const filtros: Array<(l: Linha) => boolean> = [];
    let limite = Infinity;
    let inserir: Linha | null = null;
    const executar = () => {
      if (inserir) {
        const nova = { id: `id-${(tabelas[nome] ??= []).length + 1}`, ...inserir };
        tabelas[nome]!.push(nova);
        return [nova];
      }
      return (tabelas[nome] ?? []).filter((l) => filtros.every((f) => f(l))).slice(0, limite);
    };
    const q = {
      select: () => q,
      insert: (l: Linha) => ((inserir = l), q),
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
      not: (c: string, _op: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) !== v), q),
      order: () => q,
      limit: (n: number) => ((limite = n), q),
      maybeSingle: async () => ({ data: executar()[0] ?? null, error: null }),
      single: async () => ({ data: executar()[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: executar(), error: null }).then(ok),
    };
    return q;
  };
  return { admin: { from } as never, consultas };
}

const ORG = "org-1";
const DA_LIGACAO = { id: "contato-1", source: "voip", source_metadata: { origem: "chamada_recebida" } };

describe("a regra", () => {
  it("só olha o contato que nasceu de ligação recebida", () => {
    expect(nasceuDeLigacaoRecebida(DA_LIGACAO)).toBe(true);
    expect(nasceuDeLigacaoRecebida({ source: "whatsapp", source_metadata: {} })).toBe(false);
    expect(nasceuDeLigacaoRecebida({ source: "voip", source_metadata: {} })).toBe(false);
  });

  it("fala do contato na transcrição, nos dois formatos do produto", () => {
    expect(transcricaoTemFalaDoContato([{ speaker: "agent", text: "Olá" }, { speaker: "customer", text: "Oi" }])).toBe(true);
    expect(transcricaoTemFalaDoContato([{ role: "user", message: "sim" }])).toBe(true);
    expect(transcricaoTemFalaDoContato([{ speaker: "agent", text: "Alô?" }, { speaker: "customer", text: "  " }])).toBe(false);
    expect(transcricaoTemFalaDoContato(null)).toBe(false);
  });

  it("sem mensagem recebida e sem ligação atendida com fala, falta a prova", async () => {
    const { admin } = banco({
      messages: [{ organization_id: ORG, contact_id: "contato-1", direction: "outbound" }],
      voice_calls: [
        { organization_id: ORG, contact_id: "contato-1", answered_at: null, transcript: [{ speaker: "customer", text: "oi" }] },
        { organization_id: ORG, contact_id: "contato-1", answered_at: "2026-11-12T10:00:00Z", transcript: [{ speaker: "agent", text: "Alô?" }] },
      ],
    });
    expect(await contatoProvouPresenca(admin, ORG, "contato-1")).toBe(false);
    expect(await faltaProvaDePresenca(admin, ORG, DA_LIGACAO)).toBe(true);
  });

  it("a mensagem recebida do contato prova", async () => {
    const { admin } = banco({ messages: [{ organization_id: ORG, contact_id: "contato-1", direction: "inbound" }] });
    expect(await faltaProvaDePresenca(admin, ORG, DA_LIGACAO)).toBe(false);
  });

  it("a ligação atendida em que o contato falou prova", async () => {
    const { admin } = banco({
      voice_calls: [
        { organization_id: ORG, contact_id: "contato-1", answered_at: "2026-11-12T10:00:00Z", transcript: [{ speaker: "customer", text: "quero saber o preço" }] },
      ],
    });
    expect(await faltaProvaDePresenca(admin, ORG, DA_LIGACAO)).toBe(false);
  });

  it("contato de outra origem não consulta o banco", async () => {
    const { admin, consultas } = banco({});
    expect(await faltaProvaDePresenca(admin, ORG, { id: "c2", source: "webhook", source_metadata: {} })).toBe(false);
    expect(consultas).toEqual([]);
  });
});

describe("a mensagem da automação", () => {
  const ctx = (contact: Linha, tabelas: Record<string, Linha[]> = {}) =>
    ({
      organizationId: ORG,
      ruleId: "regra-1",
      ruleName: "Boas-vindas",
      requestId: "req",
      admin: banco(tabelas).admin,
      context: { contact },
    }) as never;
  const contato = { ...DA_LIGACAO, is_blocked: false, phone_number: "+5511999990000", consent: {} };

  it("espera quem nasceu de ligação recebida e não provou presença", async () => {
    const r = await getAction("send_whatsapp_message")!.execute(ctx(contato), {
      channel_session_id: "sessao-1",
      template: "Oi!",
    });
    expect(r).toMatchObject({ status: "skipped", detail: { reason: "sem_prova_de_presenca" } });
  });
});

describe("a ligação da IA", () => {
  function contexto(): ContextoParaLigar {
    return {
      fatos: {
        empresaOperante: true,
        agenteDeVozId: "agente-voz",
        troncoEndpoint: "org-1-trunk-endpoint",
        negocio: { id: "negocio-1" },
        contato: {
          id: "contato-1",
          phone_number: "+5511999990000",
          is_blocked: false,
          is_personal: false,
          is_anonymized: false,
          kind: "person",
          consent: {},
          name: null,
          display_name: null,
        },
        ligacoesDaIaHoje: 0,
        maxPorDia: 1,
      },
      config: { janela: JANELA_PADRAO, max_por_dia: 1, na_recuperacao: false, pausa_por_resultado: { sem_interesse: 30, numero_errado: 365 } },
      fuso: "America/Sao_Paulo",
      empresa: "Empresa",
      negocio: { id: "negocio-1", title: null, status: "open", stage_id: null, owner_user_id: null, contact_id: "contato-1" },
      etapa: null,
      troncoDiscagem: "PJSIP/org-1-trunk-endpoint",
    };
  }
  beforeEach(() => {
    estado.contexto = contexto();
  });
  const pedir = (tabelas: Record<string, Linha[]>, tipo: "automacao" | "recuperacao" | "usuario") =>
    pedirLigacaoDaIa(banco(tabelas).admin, {
      organizationId: ORG,
      leadId: "negocio-1",
      motivo: "retomar",
      pedidaPor: { tipo, id: "x" },
      agora: new Date("2026-11-03T12:30:00Z"),
    });

  it("pedida pela automação ou pela recuperação, não entra na fila sem a prova", async () => {
    for (const tipo of ["automacao", "recuperacao"] as const) {
      const tabelas: Record<string, Linha[]> = { contacts: [{ organization_id: ORG, ...DA_LIGACAO }], voice_calls: [] };
      expect(await pedir(tabelas, tipo)).toMatchObject({ ok: false, motivo: "sem_prova_de_presenca" });
      expect(tabelas.voice_calls).toHaveLength(0);
    }
  });

  it("pedida por uma pessoa na ficha, entra na fila (quem decide é a equipe)", async () => {
    const tabelas: Record<string, Linha[]> = { contacts: [{ organization_id: ORG, ...DA_LIGACAO }], voice_calls: [] };
    expect(await pedir(tabelas, "usuario")).toMatchObject({ ok: true });
  });

  it("controle: com a mensagem recebida do contato, a automação liga", async () => {
    const tabelas: Record<string, Linha[]> = {
      contacts: [{ organization_id: ORG, ...DA_LIGACAO }],
      messages: [{ organization_id: ORG, contact_id: "contato-1", direction: "inbound" }],
      voice_calls: [],
    };
    expect(await pedir(tabelas, "automacao")).toMatchObject({ ok: true });
  });
});

describe("o follow-up do gatilho Lead criado", () => {
  it("não inscreve o lead de quem ligou sem provar presença", async () => {
    const inscritos: unknown[] = [];
    const deps = {
      db: {
        carregaPointersDeLead: async () => [{ id: "p1", organization_id: ORG, active_version_id: "v1" }],
        carregaContatoDoNegocio: async () => "contato-1",
        carregaNoDeGatilho: async () => ({ id: "no-1", pedeAgente: false }),
        insereEnrollment: async (e: unknown) => (inscritos.push(e), { inserted: true, id: "e1" }),
        insereEventoDoEnrollment: async () => undefined,
      },
      gateDb: {},
      clock: () => new Date(),
    } as unknown as GatilhoLeadDeps;
    const linha = {
      id: "ev-1",
      organization_id: ORG,
      event_type: "lead.created",
      entity_kind: "crm_lead",
      entity_id: "negocio-1",
      payload: {},
      metadata: { source: "nascimento-da-conversa", telefone_verificado: false },
    };
    const r = await aplicaGatilhoDeLead(deps, linha as never);
    expect(r.sem_prova_de_presenca).toBe(1);
    expect(inscritos).toHaveLength(0);
  });
});
