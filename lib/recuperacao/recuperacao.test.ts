/**
 * 6.3 do pós-virada: as regras puras da recuperação de lead e a P7.
 */
import { describe, expect, it } from "vitest";

import { ehEnvioAutomaticoDeFluxo, recusaPrimeiroContato } from "@/lib/channels/primeiro-contato";

import { canalDoToque } from "./canal";
import { DIAS_PADRAO, PASSOS_PADRAO, configDaRecuperacao, dataDoPasso, recuperacaoSchema, textoDoPasso } from "./config";
import { esperaAteOHorario } from "./rodada";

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
