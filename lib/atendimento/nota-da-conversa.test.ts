/**
 * A nota das conversas do agente (6.6, Fase 4): só a empresa que ligou, só
 * conversa parada que o agente atendeu, uma vez por trecho de conversa, e
 * falha do modelo sem derrubar a rodada.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai/skills/db", () => ({ getSkillsPool: () => null }));

import {
  houveAtendimentoDaIa,
  lerNotaDaIa,
  notaLigada,
  precisaDeNota,
  rodarNotaDasConversas,
  transcricaoDaConversa,
  type MensagemDaConversa,
} from "./nota-da-conversa";

type Linha = Record<string, unknown>;

/** Banco falso mínimo: o suficiente para as consultas da rodada. */
function bancoFalso(tabelas: Record<string, Linha[]>) {
  const atualizacoes: Array<{ tabela: string; valores: Linha; filtros: Linha }> = [];
  const pega = (linha: Linha, caminho: string) =>
    caminho.split(/->>?/).reduce<unknown>((v, k) => (v as Record<string, unknown> | null)?.[k], linha);
  function consulta(tabela: string) {
    const filtros: Array<(l: Linha) => boolean> = [];
    const igual: Linha = {};
    let atualizar: Linha | null = null;
    let limite = Infinity;
    let ordem: { coluna: string; asc: boolean } | null = null;
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => {
        igual[c] = v;
        filtros.push((l) => String(pega(l, c)) === String(v));
        return q;
      },
      in: (c: string, vs: unknown[]) => (filtros.push((l) => vs.includes(l[c])), q),
      lte: (c: string, v: string) => (filtros.push((l) => String(l[c]) <= v), q),
      gte: (c: string, v: string) => (filtros.push((l) => String(l[c]) >= v), q),
      order: (coluna: string, o?: { ascending?: boolean }) => ((ordem = { coluna, asc: o?.ascending !== false }), q),
      limit: (n: number) => ((limite = n), q),
      update: (v: Linha) => ((atualizar = v), q),
      maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
      then: (ok: (r: { data: Linha[]; error: null }) => unknown) => {
        if (atualizar) {
          atualizacoes.push({ tabela, valores: atualizar, filtros: igual });
          for (const l of linhas()) Object.assign(l, atualizar);
        }
        return Promise.resolve({ data: linhas().slice(0, limite), error: null }).then(ok);
      },
    };
    const linhas = () => {
      const r = (tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
      const o = ordem;
      return o ? r.slice().sort((a, b) => (String(a[o.coluna]) < String(b[o.coluna]) ? -1 : 1) * (o.asc ? 1 : -1)) : r;
    };
    return q;
  }
  return { admin: { from: consulta } as never, atualizacoes };
}

const agora = new Date("2026-11-11T20:00:00Z");
const conversa = (id: string, last: string, metadata: Linha = {}) => ({
  id,
  organization_id: "org1",
  is_group: false,
  channel: "whatsapp",
  last_message_at: last,
  metadata,
});
let relogio = 0;
const msg = (conversation_id: string, direction: string, sent_via: string | null, body: string) => ({
  organization_id: "org1",
  created_at: `2026-11-11T10:00:${String(relogio++).padStart(2, "0")}Z`,
  conversation_id,
  direction,
  sent_via,
  body,
  media_derived_text: null,
});

describe("nota da conversa", () => {
  it("transcrição separa cliente, IA e equipe, e só há atendimento quando a IA respondeu e o cliente escreveu", () => {
    const m: MensagemDaConversa[] = [
      { direction: "inbound", sent_via: null, body: "Oi, quanto custa?", media_derived_text: null },
      { direction: "outbound", sent_via: "ai", body: "Olá! Custa R$ 100.", media_derived_text: null },
      { direction: "outbound", sent_via: "user", body: "Posso ajudar?", media_derived_text: null },
      { direction: "inbound", sent_via: null, body: null, media_derived_text: "áudio: quero marcar" },
    ];
    expect(transcricaoDaConversa(m)).toBe("Cliente: Oi, quanto custa?\nIA: Olá! Custa R$ 100.\nEquipe: Posso ajudar?\nCliente: áudio: quero marcar");
    expect(houveAtendimentoDaIa(m)).toBe(true);
    expect(houveAtendimentoDaIa(m.filter((x) => x.sent_via !== "ai"))).toBe(false);
  });

  it("nasce desligada e só liga com true explícito", () => {
    expect(notaLigada({})).toBe(false);
    expect(notaLigada({ nota_da_conversa: { ligada: "true" } })).toBe(false);
    expect(notaLigada({ nota_da_conversa: { ligada: true } })).toBe(true);
  });

  it("a rodada dá nota à conversa parada que a IA atendeu, pula a sem IA e não repete a já avaliada", async () => {
    const { admin } = bancoFalso({
      organizations: [
        { id: "org1", status: "active", settings: { nota_da_conversa: { ligada: true } } },
        { id: "org2", status: "active", settings: {} },
      ],
      conversations: [
        conversa("c1", "2026-11-11T15:00:00Z"),
        conversa("c2", "2026-11-11T14:00:00Z"),
        conversa("c3", "2026-11-11T13:00:00Z", { nota_da_ia: { ate: "2026-11-11T13:00:00Z", avaliada_em: "x", nota: 7 } }),
        conversa("c4", "2026-11-11T19:30:00Z"), // parada há meia hora: ainda não
      ],
      messages: [
        msg("c1", "inbound", null, "Oi"),
        msg("c1", "outbound", "ai", "Olá, como posso ajudar?"),
        msg("c2", "inbound", null, "Oi"),
        msg("c2", "outbound", "user", "Oi, aqui é a Ana"),
        msg("c4", "inbound", null, "Oi"),
        msg("c4", "outbound", "ai", "Olá"),
      ],
    });
    const chamarModelo = vi.fn(async () => ({ nota: 8, ponto_forte: "Respondeu rápido.", ponto_fraco: " Não perguntou o nome. " }));
    const r = await rodarNotaDasConversas(admin, { agora }, { chamarModelo });
    expect(r).toEqual({ empresas: 1, avaliadas: 1, puladas: 1, falharam: 0 });
    expect(chamarModelo).toHaveBeenCalledTimes(1);
    expect(chamarModelo.mock.calls[0]).toEqual(["Cliente: Oi\nIA: Olá, como posso ajudar?", "org1"]);

    const segunda = await rodarNotaDasConversas(admin, { agora }, { chamarModelo });
    expect(segunda).toEqual({ empresas: 1, avaliadas: 0, puladas: 0, falharam: 0 });
  });

  it("guarda a nota com a hora da última mensagem lida, e a falha do modelo vira erro na nota", async () => {
    const tabelas = {
      organizations: [{ id: "org1", status: "active", settings: { nota_da_conversa: { ligada: true } } }],
      conversations: [conversa("c1", "2026-11-11T15:00:00Z", { outra: 1 }), conversa("c2", "2026-11-11T14:00:00Z")],
      messages: [msg("c1", "inbound", null, "Oi"), msg("c1", "outbound", "ai", "Olá"), msg("c2", "inbound", null, "Oi"), msg("c2", "outbound", "ai", "Olá")],
    };
    const { admin } = bancoFalso(tabelas);
    let vez = 0;
    const r = await rodarNotaDasConversas(admin, { agora }, {
      chamarModelo: async () => {
        vez += 1;
        if (vez === 2) throw new Error("sem crédito");
        return { nota: 6, ponto_forte: "Foi cordial.", ponto_fraco: "Demorou a oferecer horário." };
      },
    });
    expect(r).toMatchObject({ avaliadas: 1, falharam: 1 });
    const c1 = tabelas.conversations[0]!.metadata as Linha;
    expect(c1.outra).toBe(1);
    expect(lerNotaDaIa(c1)).toMatchObject({ ate: "2026-11-11T15:00:00Z", nota: 6, ponto_fraco: "Demorou a oferecer horário.", erro: null });
    expect(lerNotaDaIa(tabelas.conversations[1]!.metadata)).toMatchObject({ nota: null, erro: "sem crédito" });
  });

  it("nota que falhou tenta de novo depois de 6 horas; a que deu certo só com mensagem nova", () => {
    const ate = "2026-11-11T15:00:00Z";
    const falhou = { ate, avaliada_em: "2026-11-11T16:00:00Z", erro: "sem crédito" };
    expect(precisaDeNota({ last_message_at: ate, metadata: { nota_da_ia: falhou } }, new Date("2026-11-11T21:00:00Z"))).toBe(false);
    expect(precisaDeNota({ last_message_at: ate, metadata: { nota_da_ia: falhou } }, new Date("2026-11-11T22:00:00Z"))).toBe(true);
    const deuCerto = { ate, avaliada_em: "2026-11-11T16:00:00Z", nota: 8 };
    expect(precisaDeNota({ last_message_at: ate, metadata: { nota_da_ia: deuCerto } }, new Date("2026-11-13T00:00:00Z"))).toBe(false);
    expect(precisaDeNota({ last_message_at: "2026-11-11T17:00:00Z", metadata: { nota_da_ia: deuCerto } }, agora)).toBe(true);
  });
});
