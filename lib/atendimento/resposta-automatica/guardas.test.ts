import { describe, expect, it } from "vitest";

import { iaAtendeAConversa, vetoDaRespostaAutomatica, type FatosDaEntrada } from "./guardas";

function fatos(mudar: (f: FatosDaEntrada) => void = () => {}): FatosDaEntrada {
  const f: FatosDaEntrada = {
    mensagem: {
      id: "m",
      direction: "inbound",
      type: "text",
      body: "bom dia, quero saber o preço",
      sentAt: new Date(),
      criadaEm: new Date(),
      conversationId: "c",
      contactId: "k",
      channelSessionId: "s",
      serviceRevision: 1,
    },
    conversa: { isGrupo: false, status: "open", donoUserId: null, assigneeKind: null, serviceRevision: 1, encerradaEm: null },
    contato: { bloqueado: false, anonimizado: false, pessoal: false, forceHuman: false, aiOptOut: false },
    notaDePesquisa: false,
    numeroInterno: false,
    canalForaDoAr: false,
    bloqueadoPeloModoDeTeste: false,
    haAgenteNoNumero: false,
    agenteExterno: false,
  };
  mudar(f);
  return f;
}

describe("vetoDaRespostaAutomatica", () => {
  it("o caso normal passa", () => {
    expect(vetoDaRespostaAutomatica(fatos())).toBeNull();
  });

  const casos: Array<[string, (f: FatosDaEntrada) => void]> = [
    ["nao_e_entrada", (f) => (f.mensagem.direction = "outbound")],
    ["nao_e_conversa", (f) => (f.mensagem.type = "reaction")],
    ["grupo", (f) => (f.conversa.isGrupo = true)],
    ["contato_bloqueado", (f) => (f.contato.bloqueado = true)],
    ["pediu_para_sair", (f) => (f.mensagem.body = "parar")],
    ["contato_anonimizado", (f) => (f.contato.anonimizado = true)],
    ["contato_pessoal", (f) => (f.contato.pessoal = true)],
    ["numero_interno", (f) => (f.numeroInterno = true)],
    ["nota_de_pesquisa", (f) => (f.notaDePesquisa = true)],
    ["canal_fora_do_ar", (f) => (f.canalForaDoAr = true)],
    ["ia_atende", (f) => (f.haAgenteNoNumero = true)],
    ["ia_atende", (f) => (f.agenteExterno = true)],
    ["modo_de_teste", (f) => (f.bloqueadoPeloModoDeTeste = true)],
  ];
  for (const [motivo, mudar] of casos) {
    it(`veta: ${motivo}`, () => {
      expect(vetoDaRespostaAutomatica(fatos(mudar))).toBe(motivo);
    });
  }

  it("quem só usa a palavra não é opt-out", () => {
    expect(vetoDaRespostaAutomatica(fatos((f) => (f.mensagem.body = "tem como parar a dor?")))).toBeNull();
  });
});

describe("iaAtendeAConversa", () => {
  it("sem agente no número, ninguém de IA atende", () => {
    expect(iaAtendeAConversa(fatos())).toBe(false);
  });

  it("com agente, a IA atende, salvo marca de atendimento humano", () => {
    const comAgente = (m: (f: FatosDaEntrada) => void = () => {}) =>
      fatos((f) => {
        f.haAgenteNoNumero = true;
        m(f);
      });
    expect(iaAtendeAConversa(comAgente())).toBe(true);
    expect(iaAtendeAConversa(comAgente((f) => (f.contato.forceHuman = true)))).toBe(false);
    expect(iaAtendeAConversa(comAgente((f) => (f.contato.aiOptOut = true)))).toBe(false);
  });
});
