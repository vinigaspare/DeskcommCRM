import { describe, expect, it } from "vitest";

import {
  atendimentoDaConversa,
  esperandoResposta,
  ordenarConversas,
  ordenarNegocios,
  resumoDaFicha,
  tempoNaEtapa,
  textoDoTempoNaEtapa,
  type ConversaDaFicha,
  type NegocioDaFicha,
} from "./ficha";

const t = (texto: string) => texto;

function conversa(p: Partial<ConversaDaFicha>): ConversaDaFicha {
  return {
    id: "c",
    channel: "whatsapp",
    status: "open",
    last_message_at: null,
    last_message_preview: null,
    last_inbound_at: null,
    last_outbound_at: null,
    assigned_to_user_name: null,
    unread_count_for_assignee: 0,
    ...p,
  };
}

function negocio(p: Partial<NegocioDaFicha>): NegocioDaFicha {
  return {
    id: "n",
    title: "Negócio",
    status: "open",
    value_cents: null,
    currency: "BRL",
    updated_at: "2026-10-01T10:00:00Z",
    stage_changed_at: null,
    closed_at: null,
    funil: "Vendas",
    etapa: "Novo",
    relacionado: false,
    ...p,
  };
}

describe("a ficha única do cliente", () => {
  it("põe as conversas em andamento primeiro e a mais recente no topo", () => {
    const lista = ordenarConversas([
      conversa({ id: "fechada-nova", status: "closed", last_message_at: "2026-10-30T10:00:00Z" }),
      conversa({ id: "aberta-velha", status: "open", last_message_at: "2026-10-01T10:00:00Z" }),
      conversa({ id: "ia-nova", status: "ai_handling", last_message_at: "2026-10-29T10:00:00Z" }),
    ]);
    expect(lista.map((c) => c.id)).toEqual(["ia-nova", "aberta-velha", "fechada-nova"]);
  });

  it("põe os negócios abertos primeiro, depois ganhos e perdidos", () => {
    const lista = ordenarNegocios([
      negocio({ id: "perdido", status: "lost", updated_at: "2026-10-30T10:00:00Z" }),
      negocio({ id: "ganho", status: "won" }),
      negocio({ id: "aberto-velho", updated_at: "2026-09-01T10:00:00Z" }),
      negocio({ id: "aberto-novo", updated_at: "2026-10-20T10:00:00Z" }),
    ]);
    expect(lista.map((n) => n.id)).toEqual(["aberto-novo", "aberto-velho", "ganho", "perdido"]);
  });

  it("diz quem cuida da conversa", () => {
    expect(atendimentoDaConversa({ status: "ai_handling", assigned_to_user_name: null }, t)).toBe("IA atendendo");
    expect(atendimentoDaConversa({ status: "claimed", assigned_to_user_name: "Ana" }, t)).toBe("Com Ana");
    expect(atendimentoDaConversa({ status: "claimed", assigned_to_user_name: null }, t)).toBe("Com a equipe");
    expect(atendimentoDaConversa({ status: "open", assigned_to_user_name: null }, t)).toBe("Na fila");
    expect(atendimentoDaConversa({ status: "closed", assigned_to_user_name: null }, t)).toBe("Encerrada");
  });

  it("marca a conversa em que o cliente espera resposta", () => {
    expect(esperandoResposta({ status: "open", last_inbound_at: "2026-10-31T10:00:00Z", last_outbound_at: "2026-10-31T09:00:00Z" })).toBe(true);
    expect(esperandoResposta({ status: "open", last_inbound_at: "2026-10-31T08:00:00Z", last_outbound_at: "2026-10-31T09:00:00Z" })).toBe(false);
    expect(esperandoResposta({ status: "closed", last_inbound_at: "2026-10-31T10:00:00Z", last_outbound_at: null })).toBe(false);
    expect(esperandoResposta({ status: "open", last_inbound_at: null, last_outbound_at: null })).toBe(false);
  });

  it("resume a ficha sem arredondar o valor dos abertos", () => {
    const r = resumoDaFicha({
      conversas: [
        conversa({ status: "open", last_message_at: "2026-10-30T10:00:00Z" }),
        conversa({ status: "closed", last_message_at: "2026-10-31T10:00:00Z" }),
      ],
      negocios: [
        negocio({ value_cents: 123456 }),
        negocio({ value_cents: 1 }),
        negocio({ value_cents: null }),
        negocio({ status: "won", value_cents: 999999 }),
      ],
      tarefasAbertas: 2,
    });
    expect(r.conversasEmAndamento).toBe(1);
    expect(r.negociosAbertos).toBe(3);
    expect(r.negociosGanhos).toBe(1);
    expect(r.tarefasAbertas).toBe(2);
    expect(r.ultimaMensagemEm).toBe("2026-10-31T10:00:00Z");
    expect(r.valorAberto).toHaveLength(1);
    expect(r.valorAberto[0]!.replace(/\s/g, " ")).toBe("R$ 1.234,57");
  });

  it("sem valor nos abertos, não inventa total", () => {
    const r = resumoDaFicha({ conversas: [], negocios: [negocio({})], tarefasAbertas: 0 });
    expect(r.valorAberto).toEqual([]);
    expect(r.ultimaMensagemEm).toBeNull();
  });
});

describe("o tempo do negócio na etapa", () => {
  const agora = new Date("2026-11-18T12:00:00Z");
  const horasAtras = (h: number) => new Date(agora.getTime() - h * 3_600_000).toISOString();

  it("negócio fechado ou sem troca de etapa não tem selo", () => {
    expect(tempoNaEtapa(negocio({ status: "won", stage_changed_at: horasAtras(5) }), agora)).toBeNull();
    expect(tempoNaEtapa(negocio({ stage_changed_at: null }), agora)).toBeNull();
  });

  it("texto curto: horas no primeiro dia, dias depois", () => {
    const texto = (h: number) => textoDoTempoNaEtapa(tempoNaEtapa(negocio({ stage_changed_at: horasAtras(h) }), agora)!, t);
    expect(texto(0.5)).toBe("nesta etapa há menos de 1 h");
    expect(texto(8)).toBe("nesta etapa há 8 h");
    expect(texto(30)).toBe("nesta etapa há 1 dia");
    expect(texto(50)).toBe("nesta etapa há 2 dias");
  });

  it("parado é a régua do Início: mais de 3 dias sem trocar de etapa nem ter atividade", () => {
    const parado = tempoNaEtapa(negocio({ stage_changed_at: horasAtras(9 * 24 + 2) }), agora)!;
    expect(parado.parado).toBe(true);
    expect(textoDoTempoNaEtapa(parado, t)).toBe("parado há 9 dias");

    const mexido = tempoNaEtapa(
      negocio({ stage_changed_at: horasAtras(9 * 24), last_activity_at: horasAtras(5) }),
      agora,
    )!;
    expect(mexido.parado).toBe(false);
    expect(textoDoTempoNaEtapa(mexido, t)).toBe("nesta etapa há 9 dias");

    // Controle da fronteira: dois dias e meio ainda não é parado.
    expect(tempoNaEtapa(negocio({ stage_changed_at: horasAtras(60) }), agora)!.parado).toBe(false);
  });
});
