/**
 * 6.3 do pós-virada: as regras puras da recuperação de lead e a P7.
 */
import { describe, expect, it } from "vitest";

import { ehEnvioAutomaticoDeFluxo, recusaPrimeiroContato } from "@/lib/channels/primeiro-contato";

import { canalDoToque } from "./canal";
import { DIAS_PADRAO, PASSOS_PADRAO, configDaRecuperacao, dataDoPasso, recuperacaoSchema, textoDoPasso } from "./config";
import { abrirRecuperacao, esperaAteOHorario, motivoParaNaoTocar, rodarRecuperacao } from "./rodada";

describe("P7: envio automático não abre conversa pelo WhatsApp não oficial", () => {
  it("recusa só quando é automático, em número com risco de banimento, para quem nunca conversou", () => {
    expect(recusaPrimeiroContato({ automatico: true, provider: "waha", jaConversou: false })).toBe(true);
    expect(recusaPrimeiroContato({ automatico: true, provider: "waha", jaConversou: true })).toBe(false);
    expect(recusaPrimeiroContato({ automatico: true, provider: "meta_cloud", jaConversou: false })).toBe(false);
    expect(recusaPrimeiroContato({ automatico: false, provider: "waha", jaConversou: false })).toBe(false);
  });

  it("automático é passo de follow-up ou de recuperação; campanha e tela ficam de fora", () => {
    expect(ehEnvioAutomaticoDeFluxo({ enrollmentId: "e1" })).toBe(true);
    expect(ehEnvioAutomaticoDeFluxo({ recuperacaoId: "r1" })).toBe(true);
    expect(ehEnvioAutomaticoDeFluxo({})).toBe(false);
    expect(ehEnvioAutomaticoDeFluxo(undefined)).toBe(false);
  });
});

describe("canal do toque", () => {
  const todos = { whatsappPermitido: true, emailPermitido: true };
  it("usa o preferido quando pode", () => {
    expect(canalDoToque("whatsapp", todos)).toBe("whatsapp");
    expect(canalDoToque("email", todos)).toBe("email");
    expect(canalDoToque("ligacao", { whatsappPermitido: false, emailPermitido: false })).toBe("ligacao");
  });
  it("base fria nunca recebe WhatsApp: cai para o e-mail, ou para nenhum", () => {
    expect(canalDoToque("whatsapp", { whatsappPermitido: false, emailPermitido: true })).toBe("email");
    expect(canalDoToque("whatsapp", { whatsappPermitido: false, emailPermitido: false })).toBe("nenhum");
    expect(canalDoToque("email", { whatsappPermitido: true, emailPermitido: false })).toBe("whatsapp");
  });
});

describe("configuração", () => {
  it("o padrão é o do plano: 30 a 180 de 30 em 30, depois de 15 em 15 até 360", () => {
    expect(DIAS_PADRAO.slice(0, 6)).toEqual([30, 60, 90, 120, 150, 180]);
    expect(DIAS_PADRAO.at(-1)).toBe(360);
    expect(DIAS_PADRAO).toHaveLength(18);
    expect(DIAS_PADRAO.every((d, i) => i === 0 || d > DIAS_PADRAO[i - 1]!)).toBe(true);
  });
  it("vem desligada, e valor estragado vira o padrão desligado", () => {
    expect(configDaRecuperacao({}).ligada).toBe(false);
    expect(configDaRecuperacao({ recuperacao: { ligada: "sim" } }).ligada).toBe(false);
    expect(configDaRecuperacao({ recuperacao: { ligada: true } }).passos).toEqual(PASSOS_PADRAO);
  });
  it("recusa passos fora de ordem", () => {
    const r = recuperacaoSchema.safeParse({ ligada: true, passos: [{ dia: 60, canal: "email", texto: "a" }, { dia: 30, canal: "email", texto: "b" }] });
    expect(r.success).toBe(false);
  });
  it("a data do passo conta do dia da perda, e acaba quando os passos acabam", () => {
    const perdido = new Date("2026-11-01T12:00:00Z");
    expect(dataDoPasso(perdido, PASSOS_PADRAO, 0)?.toISOString()).toBe("2026-12-01T12:00:00.000Z");
    expect(dataDoPasso(perdido, PASSOS_PADRAO, 18)).toBeNull();
  });
  it("o texto usa o primeiro nome e o motivo do momento, sem buraco quando faltam", () => {
    const passo = { dia: 30, canal: "whatsapp" as const, texto: "Oi, {nome}! {motivo_do_momento} Responda aqui.", motivo_do_momento: "Temos turma nova em dezembro." };
    expect(textoDoPasso(passo, "Ana")).toBe("Oi, Ana! Temos turma nova em dezembro. Responda aqui.");
    expect(textoDoPasso({ ...passo, motivo_do_momento: undefined }, null)).toBe("Oi! Responda aqui.");
  });
});

describe("horário do toque", () => {
  it("só entre 9h e 20h no fuso da empresa", () => {
    expect(esperaAteOHorario(new Date("2026-11-03T13:00:00Z"), "America/Sao_Paulo")).toBe(0);
    expect(esperaAteOHorario(new Date("2026-11-03T09:00:00Z"), "America/Sao_Paulo")).toBe(3 * 3_600_000);
    expect(esperaAteOHorario(new Date("2026-11-03T23:30:00Z"), "America/Sao_Paulo")).toBe(13 * 3_600_000);
  });
});

/**
 * Lote 6: a recuperação é contato comercial. Contato pessoal, anonimizado ou
 * que recusou marketing não recebe toque, e a agenda para com motivo próprio.
 */
describe("quem a recuperação não toca", () => {
  it("motivo por marca do contato; contato comum passa", () => {
    expect(motivoParaNaoTocar({})).toBeNull();
    expect(motivoParaNaoTocar({ consent: { marketing: { granted_at: "2026-01-01" } } })).toBeNull();
    expect(motivoParaNaoTocar({ is_personal: true })).toBe("contato_pessoal");
    expect(motivoParaNaoTocar({ is_anonymized: true })).toBe("anonimizado");
    expect(motivoParaNaoTocar({ is_blocked: true })).toBe("contato_fora_de_contato");
    expect(motivoParaNaoTocar({ consent: { marketing: { declined_at: "2026-10-01T00:00:00Z" } } })).toBe("recusou_marketing");
  });

  type Linha = Record<string, unknown>;
  function adminFalso(tabelas: Record<string, Linha[]>) {
    const updates: Array<{ tabela: string; valores: Linha }> = [];
    const inserts: Array<{ tabela: string; valores: Linha }> = [];
    function from(tabela: string) {
      const filtros: Array<[string, unknown]> = [];
      let op: "select" | "update" | "insert" = "select";
      let valores: Linha = {};
      const linhas = () => (tabelas[tabela] ?? []).filter((l) => filtros.every(([k, v]) => l[k] === v));
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtros.push([k, v]), b),
        lte: () => b,
        in: () => b,
        not: () => b,
        order: () => b,
        limit: () => b,
        update: (v: Linha) => ((op = "update"), (valores = v), b),
        insert: (v: Linha) => {
          inserts.push({ tabela, valores: v });
          return Promise.resolve({ error: null });
        },
        maybeSingle: () => Promise.resolve({ data: linhas()[0] ?? null, error: null }),
        then: (ok: (r: unknown) => unknown, erro?: (e: unknown) => unknown) => {
          if (op === "update") updates.push({ tabela, valores });
          return Promise.resolve({ data: op === "select" ? linhas() : null, error: null }).then(ok, erro);
        },
      };
      return b;
    }
    return { admin: { from } as never, updates, inserts };
  }

  const ORG = "fb620000-0000-4000-8000-000000000001";
  const LEAD = "fb620000-0000-4000-8000-000000000002";
  const CONTATO = "fb620000-0000-4000-8000-000000000003";
  const AGENDA = "fb620000-0000-4000-8000-000000000004";
  // 13h UTC = 10h em São Paulo: dentro do horário do toque.
  const agora = new Date("2026-11-03T13:00:00Z");

  function cenario(marcas: Linha) {
    return adminFalso({
      lead_recoveries: [{ id: AGENDA, organization_id: ORG, lead_id: LEAD, contact_id: CONTATO, perdido_em: "2026-10-01T13:00:00Z", passo: 0, situacao: "ativa" }],
      organizations: [{ id: ORG, settings: { recuperacao: { ligada: true } }, timezone: "America/Sao_Paulo" }],
      crm_leads: [{ id: LEAD, organization_id: ORG, status: "lost", contact_id: CONTATO, title: "Negócio", owner_user_id: null }],
      contacts: [{ id: CONTATO, organization_id: ORG, name: "Fulano Teste", display_name: null, phone_number: "+5511900000000", email: null, is_blocked: false, ...marcas }],
    });
  }

  it.each([
    [{ is_personal: true }, "contato_pessoal"],
    [{ is_anonymized: true }, "anonimizado"],
    [{ consent: { marketing: { declined_at: "2026-10-01T00:00:00Z" } } }, "recusou_marketing"],
  ])("a rodada para a agenda sem tocar: %o", async (marcas, motivo) => {
    const { admin, updates, inserts } = cenario(marcas);
    const r = await rodarRecuperacao(admin, { agora, orgsParadas: new Set(), requestId: "teste" });
    expect(r).toMatchObject({ examinadas: 1, tocadas: 0, fechadas: 1 });
    expect(inserts).toEqual([]);
    expect(updates).toEqual([{ tabela: "lead_recoveries", valores: expect.objectContaining({ situacao: "parada", motivo_do_fim: motivo }) }]);
  });

  it.each([[{ is_personal: true }], [{ is_anonymized: true }], [{ consent: { marketing: { declined_at: "2026-10-01T00:00:00Z" } } }]])(
    "o negócio perdido não abre agenda: %o",
    async (marcas) => {
      const { admin, inserts } = cenario(marcas);
      expect(await abrirRecuperacao(admin, { organizationId: ORG, leadId: LEAD, agora })).toBe("fora_de_contato");
      expect(inserts).toEqual([]);
    },
  );

  it("contato comum abre a agenda como sempre", async () => {
    const { admin, inserts } = cenario({});
    expect(await abrirRecuperacao(admin, { organizationId: ORG, leadId: LEAD, agora })).toBe("aberta");
    expect(inserts).toHaveLength(1);
  });
});
