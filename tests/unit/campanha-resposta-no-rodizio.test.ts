/**
 * RESPOSTA DE CAMPANHA NO RODÍZIO (Bloco 6, passo 6.2 do plano do pós-virada).
 *
 * O envio da campanha abria a conversa e o gatilho pedia o rodízio na hora: em
 * `round_robin`, cada destinatário virava conversa de um atendente antes de
 * responder. Agora o rodízio espera a resposta, e é a resposta que o pede.
 * Este arquivo prende as duas metades e a ordem delas.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  aguardaRespostaDaCampanha,
  conversaAguardaRespostaDaCampanha,
  pedirRodizioParaARespostaDaCampanha,
} from "@/lib/campanhas/resposta-no-rodizio";

const ORG = "11111111-1111-4111-8111-111111111111";
const CONTATO = "22222222-2222-4222-8222-222222222222";
const CONVERSA = "33333333-3333-4333-8333-333333333333";

describe("conversaAguardaRespostaDaCampanha (pura)", () => {
  it("envio saindo e nenhuma mensagem do contato: aguarda", () => {
    expect(
      conversaAguardaRespostaDaCampanha(
        [{ status: "sending", sending_at: "2026-11-02T12:00:00Z", sent_at: null }],
        null,
      ),
    ).toBe(true);
  });

  it("contato que já conversou ANTES da campanha e não respondeu a ela: aguarda", () => {
    expect(
      conversaAguardaRespostaDaCampanha(
        [{ status: "delivered", sending_at: "2026-11-02T12:00:00Z", sent_at: "2026-11-02T12:00:01Z" }],
        "2026-10-20T09:00:00Z",
      ),
    ).toBe(true);
  });

  it("contato escreveu DEPOIS da campanha: não aguarda mais, vai para o rodízio", () => {
    expect(
      conversaAguardaRespostaDaCampanha(
        [{ status: "read", sending_at: "2026-11-02T12:00:00Z", sent_at: "2026-11-02T12:00:01Z" }],
        "2026-11-02T12:05:00Z",
      ),
    ).toBe(false);
  });

  it("envio que falhou, foi pulado ou já respondido não segura ninguém", () => {
    for (const status of ["failed", "skipped", "replied", "opted_out", "pending", "cancelled"]) {
      expect(
        conversaAguardaRespostaDaCampanha(
          [{ status, sending_at: "2026-11-02T12:00:00Z", sent_at: "2026-11-02T12:00:01Z" }],
          null,
        ),
        status,
      ).toBe(false);
    }
  });

  it("sem envio nenhum: conversa comum, o rodízio de sempre", () => {
    expect(conversaAguardaRespostaDaCampanha([], null)).toBe(false);
  });
});

function clienteDuble(resposta: { data: unknown; error: { message: string } | null }) {
  const chamadas: Array<{ tabela?: string; metodo: string; args: unknown[] }> = [];
  const cadeia: Record<string, unknown> = {};
  for (const metodo of ["select", "eq", "in", "or", "order"]) {
    cadeia[metodo] = (...args: unknown[]) => {
      chamadas.push({ metodo, args });
      return cadeia;
    };
  }
  cadeia.limit = (...args: unknown[]) => {
    chamadas.push({ metodo: "limit", args });
    return Promise.resolve(resposta);
  };
  const rpcs: Array<{ nome: string; args: unknown }> = [];
  const client = {
    from(tabela: string) {
      chamadas.push({ tabela, metodo: "from", args: [tabela] });
      return cadeia;
    },
    rpc(nome: string, args: unknown) {
      rpcs.push({ nome, args });
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { client, chamadas, rpcs };
}

describe("aguardaRespostaDaCampanha (leitura)", () => {
  it("filtra pela organização e pelo contato, e aplica a regra", async () => {
    const { client, chamadas } = clienteDuble({
      data: [{ status: "sent", sending_at: "2026-11-02T12:00:00Z", sent_at: "2026-11-02T12:00:01Z" }],
      error: null,
    });
    const aguarda = await aguardaRespostaDaCampanha(client as never, {
      organizationId: ORG,
      contactId: CONTATO,
      ultimaEntradaEm: null,
      settings: {},
      agora: new Date("2026-11-02T12:01:00Z"),
    });
    expect(aguarda).toBe(true);
    const eqs = chamadas.filter((c) => c.metodo === "eq").map((c) => c.args);
    expect(eqs).toContainEqual(["organization_id", ORG]);
    expect(eqs).toContainEqual(["contact_id", CONTATO]);
    expect(chamadas[0]).toMatchObject({ tabela: "campaign_recipients" });
  });

  it("erro de leitura distribui como sempre (nunca deixa resposta sem dono)", async () => {
    const { client } = clienteDuble({ data: null, error: { message: "boom" } });
    await expect(
      aguardaRespostaDaCampanha(client as never, {
        organizationId: ORG,
        contactId: CONTATO,
        ultimaEntradaEm: null,
        settings: {},
        agora: new Date(),
      }),
    ).resolves.toBe(false);
  });

  it("conversa sem contato não vira consulta", async () => {
    const { client, chamadas } = clienteDuble({ data: [], error: null });
    expect(
      await aguardaRespostaDaCampanha(client as never, {
        organizationId: ORG,
        contactId: null,
        ultimaEntradaEm: null,
        settings: {},
        agora: new Date(),
      }),
    ).toBe(false);
    expect(chamadas).toEqual([]);
  });
});

describe("pedirRodizioParaARespostaDaCampanha", () => {
  it("conversa de campanha: pede o rodízio pela função do banco", async () => {
    const { client, rpcs, chamadas } = clienteDuble({ data: [{ id: "r1" }], error: null });
    const pediu = await pedirRodizioParaARespostaDaCampanha(client as never, {
      organizationId: ORG,
      conversationId: CONVERSA,
    });
    expect(pediu).toBe(true);
    expect(rpcs).toEqual([
      { nome: "fn_request_channel_routing", args: { p_org: ORG, p_conversation: CONVERSA } },
    ]);
    const eqs = chamadas.filter((c) => c.metodo === "eq").map((c) => c.args);
    expect(eqs).toContainEqual(["organization_id", ORG]);
    expect(eqs).toContainEqual(["conversation_id", CONVERSA]);
  });

  it("conversa que nenhuma campanha abriu: não pede nada", async () => {
    const { client, rpcs } = clienteDuble({ data: [], error: null });
    expect(
      await pedirRodizioParaARespostaDaCampanha(client as never, {
        organizationId: ORG,
        conversationId: CONVERSA,
      }),
    ).toBe(false);
    expect(rpcs).toEqual([]);
  });

  it("erro do banco sobe, para o dreno tentar de novo", async () => {
    const { client } = clienteDuble({ data: null, error: { message: "boom" } });
    await expect(
      pedirRodizioParaARespostaDaCampanha(client as never, {
        organizationId: ORG,
        conversationId: CONVERSA,
      }),
    ).rejects.toThrow(/boom/);
  });
});

describe("as duas metades estão ligadas", () => {
  it("o worker do rodízio fecha sem dono a conversa que aguarda resposta, antes de decidir", () => {
    const fonte = readFileSync("lib/routing/worker.ts", "utf8");
    const espera = fonte.indexOf("await aguardaRespostaDaCampanha(");
    const decide = fonte.indexOf("decideRouting({");
    expect(espera).toBeGreaterThan(0);
    expect(espera).toBeLessThan(decide);
    expect(fonte).toContain('markDone(event, "skipped_aguardando_resposta_da_campanha")');
  });

  it("o consumidor da resposta pede o rodízio depois de carimbar a resposta", () => {
    const fonte = readFileSync("lib/campanhas/resposta.handler.ts", "utf8");
    const carimba = fonte.indexOf("aplicarRespostaNaCampanha(admin");
    const pede = fonte.indexOf("pedirRodizioParaARespostaDaCampanha(admin");
    expect(carimba).toBeGreaterThan(0);
    expect(pede).toBeGreaterThan(carimba);
  });
});
