// @vitest-environment node
import { describe, expect, it } from "vitest";

import { agrupaTimeline } from "@/lib/leads/timeline-grouping";
import {
  PAGINA_DE_ATIVIDADES,
  TIPO_MENSAGEM_ENVIADA,
  contagemDoBloco,
  TIPO_MENSAGEM_RECEBIDA,
  atorDaMensagem,
  juntaComMensagens,
  mensagemComoItem,
  rotuloDaMensagem,
  type MensagemDoNegocio,
} from "@/lib/leads/linha-do-tempo-com-mensagens";
import type { TimelineItemView } from "@/lib/types/contacts";

/**
 * Nautilus: a conversa na linha do tempo do negócio. A mensagem vira um item no
 * formato da atividade e entra na mesma lista, em ordem.
 */

const LEAD = "11111111-1111-4111-8111-111111111111";

function msg(over: Partial<MensagemDoNegocio>): MensagemDoNegocio {
  return {
    id: "m1",
    organization_id: "org",
    contact_id: "c1",
    direction: "inbound",
    type: "text",
    body: "Oi, quero marcar uma avaliação",
    sent_at: "2026-10-29T12:00:00Z",
    sent_via: "external_device",
    sent_by_user_id: null,
    ...over,
  };
}

function atividade(id: string, quando: string): TimelineItemView {
  return {
    id,
    organization_id: "org",
    lead_id: LEAD,
    contact_id: "c1",
    source_module: "crm",
    source_id: null,
    type: "stage_changed",
    payload: {},
    metadata: {},
    performed_at: quando,
    performed_by_user_id: null,
    actor_kind: "ai",
  };
}

describe("quem falou", () => {
  it("recebida é do cliente; enviada é da IA, do atendente, da automação ou do celular", () => {
    expect(atorDaMensagem({ direction: "inbound", sent_via: "external_device", sent_by_user_id: null })).toBe("contact");
    expect(atorDaMensagem({ direction: "outbound", sent_via: "ai", sent_by_user_id: null })).toBe("ai");
    expect(atorDaMensagem({ direction: "outbound", sent_via: "user", sent_by_user_id: "u1" })).toBe("user");
    expect(atorDaMensagem({ direction: "outbound", sent_via: "automation", sent_by_user_id: null })).toBe("rule");
    expect(atorDaMensagem({ direction: "outbound", sent_via: "external_device", sent_by_user_id: null })).toBe("user");
  });
});

describe("mensagemComoItem", () => {
  it("vira item da linha do tempo com o trecho, o tipo e o nome do cliente", () => {
    const item = mensagemComoItem(msg({}), { leadId: LEAD, nomeDoContato: "Maria" });
    expect(item).toMatchObject({
      id: "msg:m1",
      lead_id: LEAD,
      type: TIPO_MENSAGEM_RECEBIDA,
      performed_at: "2026-10-29T12:00:00Z",
      actor_kind: "contact",
      actor_user_name: "Maria",
      reason: "Oi, quero marcar uma avaliação",
    });
  });

  it("mídia sem legenda aparece pelo tipo, e texto longo é cortado", () => {
    expect(mensagemComoItem(msg({ type: "audio", body: null }), { leadId: LEAD, nomeDoContato: null }).reason).toBe("[áudio]");
    const longo = mensagemComoItem(msg({ body: "a".repeat(400) }), { leadId: LEAD, nomeDoContato: null }).reason!;
    expect(longo.length).toBe(160);
    expect(longo.endsWith("…")).toBe(true);
  });

  it("enviada pela equipe não leva o nome do cliente", () => {
    const item = mensagemComoItem(msg({ direction: "outbound", sent_via: "user", sent_by_user_id: "u1" }), {
      leadId: LEAD,
      nomeDoContato: "Maria",
    });
    expect(item.type).toBe(TIPO_MENSAGEM_ENVIADA);
    expect(item.actor_user_name).toBeNull();
    expect(item.performed_by_user_id).toBe("u1");
  });
});

describe("juntaComMensagens", () => {
  const conversa = [
    mensagemComoItem(msg({ id: "a", sent_at: "2026-10-29T12:00:00Z" }), { leadId: LEAD, nomeDoContato: null }),
    mensagemComoItem(msg({ id: "b", sent_at: "2026-10-29T10:00:00Z" }), { leadId: LEAD, nomeDoContato: null }),
  ];

  it("intercala por horário, da mais recente para a mais antiga", () => {
    const tudo = juntaComMensagens([atividade("x", "2026-10-29T11:00:00Z")], conversa);
    expect(tudo.map((i) => i.id)).toEqual(["msg:a", "x", "msg:b"]);
  });

  it("⛔ com a página de atividades cheia, mensagem mais antiga que ela não entra sozinha", () => {
    const pagina = Array.from({ length: PAGINA_DE_ATIVIDADES }, (_, i) =>
      atividade(`x${i}`, new Date(Date.parse("2026-10-29T11:00:00Z") + i * 1000).toISOString()),
    );
    const tudo = juntaComMensagens(pagina, conversa);
    expect(tudo.some((i) => i.id === "msg:a")).toBe(true);
    expect(tudo.some((i) => i.id === "msg:b")).toBe(false);
  });

  it("CONTROLE: sem mensagem, a lista é a de antes", () => {
    const antes = [atividade("x", "2026-10-29T11:00:00Z")];
    expect(juntaComMensagens(antes, [])).toEqual(antes);
  });

  it("o agrupamento de sempre aceita a mensagem como item", () => {
    const blocos = agrupaTimeline(juntaComMensagens([atividade("x", "2026-10-29T11:00:00Z")], conversa));
    expect(blocos.length).toBeGreaterThan(0);
  });
});

describe("rótulo", () => {
  it("mensagem tem rótulo próprio; o resto cai no vocabulário de atividade", () => {
    expect(rotuloDaMensagem(TIPO_MENSAGEM_RECEBIDA)).toBe("Mensagem do cliente");
    expect(rotuloDaMensagem(TIPO_MENSAGEM_ENVIADA)).toBe("Mensagem enviada");
    expect(rotuloDaMensagem("stage_changed")).toBeNull();
  });
});

describe("o rótulo do bloco conta mensagens e ações à parte", () => {
  it("separa as duas contagens", () => {
    expect(
      contagemDoBloco([
        { type: TIPO_MENSAGEM_RECEBIDA },
        { type: TIPO_MENSAGEM_ENVIADA },
        { type: "stage_changed" },
      ]),
    ).toEqual({ mensagens: 2, acoes: 1 });
  });

  it("⛔ CONTROLE: só atividades não viram mensagem", () => {
    expect(contagemDoBloco([{ type: "note_added" }, { type: "tag_added" }])).toEqual({ mensagens: 0, acoes: 2 });
  });
});
