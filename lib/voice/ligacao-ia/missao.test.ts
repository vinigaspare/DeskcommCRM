import { describe, expect, it } from "vitest";

import {
  FERRAMENTA_REGISTRAR_RESULTADO,
  instrucoesDaMissao,
  lerArgumentosDoResultado,
  lerMetadadoDaLigacaoIa,
  RESULTADOS_DA_IA,
  RESULTADOS_DA_LIGACAO,
  ROTULO_DO_RESULTADO,
} from "./missao";
import { fraseDaLinhaDoTempo, resultadoFinal } from "./concluir";
import { lerRespostaDoResumo, promptDoResumo, transcricaoEmTexto } from "./resumo";

describe("missão da ligação", () => {
  it("leva empresa, nome, negócio, horário e a ferramenta de registrar", () => {
    const texto = instrucoesDaMissao({
      motivo: "confirmar_agenda",
      empresa: "Diálogo Freiriano",
      primeiroNome: "Ana",
      negocio: "Mentoria",
      etapa: "Agendado",
      horarioMarcado: "quinta 05/11 às 14:00",
      observacao: null,
    });
    expect(texto).toContain("em nome de Diálogo Freiriano para Ana");
    expect(texto).toContain("Horário marcado: quinta 05/11 às 14:00.");
    expect(texto).toContain("Mentoria (etapa Agendado)");
    expect(texto).toContain("registrar_resultado");
    expect(texto).toContain("nao_ligar_mais");
    expect(texto).toContain("assistente virtual");
  });

  it("ensina a falar ao telefone e não deixa qualificar sem resposta", () => {
    // A primeira ligação real (10/11/2026) emendou perguntas, falou por cima do
    // filtro de chamadas do celular e marcou "qualificado" sem resposta.
    const texto = instrucoesDaMissao({
      motivo: "qualificar",
      empresa: "Empresa Beta",
      primeiroNome: "Ana",
      negocio: null,
      etapa: null,
      horarioMarcado: null,
      observacao: null,
    });
    expect(texto).toContain("uma pergunta por vez");
    expect(texto).toContain("Nunca faça a pergunta seguinte antes de a pessoa responder");
    expect(texto).toContain("assistente automático do celular");
    expect(texto).toContain("caixa postal");
    expect(texto).toContain("no máximo duas frases");
    expect(texto).toContain("Apresente-se uma vez só");
    expect(texto).toContain("Não insista");
    expect(texto).toContain("Não anuncie o que vai fazer no sistema");
    expect(texto).toContain('Só registre "qualificado" se ela respondeu de verdade');
  });

  it("a ferramenta oferece exatamente os resultados que o CRM sabe tratar", () => {
    expect(FERRAMENTA_REGISTRAR_RESULTADO.parameters.properties.resultado.enum).toEqual([...RESULTADOS_DA_IA]);
  });

  it("argumentos tortos da OpenAI viram null, sem lançar", () => {
    expect(lerArgumentosDoResultado('{"resultado":"confirmou","observacao":"vem às 14h"}')).toEqual({
      resultado: "confirmou",
      observacao: "vem às 14h",
    });
    expect(lerArgumentosDoResultado('{"resultado":"talvez"}')).toBeNull();
    expect(lerArgumentosDoResultado("não é json")).toBeNull();
  });

  it("todo resultado tem rótulo", () => {
    for (const r of RESULTADOS_DA_LIGACAO) expect(ROTULO_DO_RESULTADO[r]).toBeTruthy();
  });

  it("metadado de ligação que não é da IA lê como null", () => {
    expect(lerMetadadoDaLigacaoIa({})).toBeNull();
    expect(lerMetadadoDaLigacaoIa(null)).toBeNull();
    expect(
      lerMetadadoDaLigacaoIa({
        ligacao_ia: {
          motivo: "retomar",
          agendada_para: "2026-11-03T12:00:00Z",
          pedida_em: "2026-11-03T11:00:00Z",
          pedida_por: { tipo: "usuario", id: "u1" },
        },
      })?.resultado,
    ).toBeNull();
  });
});

describe("resultado e linha do tempo", () => {
  it("o registro da IA vence o resumo; sem os dois, 'outro'; sem atender, 'nao_atendeu'", () => {
    expect(resultadoFinal(true, { resultado: "confirmou" }, { resultado: "sem_interesse" })).toBe("confirmou");
    expect(resultadoFinal(true, null, { resultado: "sem_interesse" })).toBe("sem_interesse");
    expect(resultadoFinal(true, null, null)).toBe("outro");
    expect(resultadoFinal(false, { resultado: "confirmou" }, null)).toBe("nao_atendeu");
  });

  it("a frase da ficha diz o motivo, o resultado e o resumo", () => {
    expect(fraseDaLinhaDoTempo("confirmar_agenda", "confirmou", "Ana confirmou que vem.", null)).toBe(
      "Ligação da IA (confirmar o horário marcado): confirmou. Ana confirmou que vem.",
    );
    expect(fraseDaLinhaDoTempo("retomar", "nao_atendeu", null, null)).toBe(
      "A IA ligou para retomar a conversa e ninguém atendeu.",
    );
  });
});

describe("resumo da ligação", () => {
  it("a transcrição vira texto com quem falou", () => {
    expect(
      transcricaoEmTexto([
        { speaker: "agent", text: "Oi, Ana!" },
        { speaker: "customer", text: " Oi " },
        { speaker: "customer", text: "" },
      ]),
    ).toBe("IA: Oi, Ana!\nPessoa: Oi");
  });

  it("o pedido manda não inventar e não repetir telefone", () => {
    const p = promptDoResumo("qualificar", "IA: oi");
    expect(p).toContain("Não invente");
    expect(p).toContain("telefone");
  });

  it("lê o JSON mesmo com cerca de código em volta, e recusa resultado fora da lista", () => {
    expect(lerRespostaDoResumo('```json\n{"resumo":"Quer remarcar para sexta.","resultado":"remarcar"}\n```')).toEqual({
      resumo: "Quer remarcar para sexta.",
      resultado: "remarcar",
    });
    expect(lerRespostaDoResumo('{"resumo":"x","resultado":"talvez"}')).toBeNull();
    expect(lerRespostaDoResumo("sem json")).toBeNull();
  });
});

describe("negócio do CRM como contexto", () => {
  const base = { empresa: "Clínica Beta", primeiroNome: "Vinicius", negocio: "Pediu informação sobre implante", etapa: null, horarioMarcado: null, observacao: null };

  it("na pesquisa, na cobrança e na validação o negócio não vira assunto da ligação", () => {
    for (const motivo of ["pesquisa_nps", "cobrar", "validar_numero"] as const) {
      const texto = instrucoesDaMissao({ ...base, motivo }, { fala: "elevenlabs" });
      expect(texto).toContain("Não puxe este assunto");
      expect(texto).not.toContain("Assunto no CRM:");
    }
    expect(instrucoesDaMissao({ ...base, motivo: "pesquisa_nps" }, { fala: "elevenlabs" })).toContain("vá direto à pesquisa");
  });

  it("na qualificação e na retomada o negócio continua sendo o assunto", () => {
    expect(instrucoesDaMissao({ ...base, motivo: "qualificar" }, { fala: "elevenlabs" })).toContain("Assunto no CRM: Pediu informação sobre implante.");
  });
});

describe("confirmar com quem a IA fala (ligação de 24/11/2026)", () => {
  const base = { empresa: "Empresa Beta", negocio: null, etapa: null, horarioMarcado: null, observacao: null } as const;

  it("confirma o nome antes do motivo e não adota nome que a transcrição inventou", () => {
    const texto = instrucoesDaMissao({ ...base, motivo: "qualificar", primeiroNome: "Vinicius" }, { fala: "elevenlabs" });
    expect(texto).toContain("Oi, falo com Vinicius?");
    expect(texto).toContain("Se ouvir um nome diferente de Vinicius, não chame a pessoa por esse nome");
    expect(texto).toContain("\"não, sou o Vinicius\"");
    expect(texto.indexOf("## Com quem você está falando")).toBeLessThan(texto.indexOf("## O que fazer nesta ligação"));
  });

  it("número errado só depois de confirmar o nome de novo", () => {
    const texto = instrucoesDaMissao({ ...base, motivo: "validar_numero", primeiroNome: "Vinicius" }, { fala: "elevenlabs" });
    expect(texto).toContain("depois de você confirmar o nome uma segunda vez");
    expect(texto).not.toContain("Se disser que não é ela ou que não conhece a pessoa, peça desculpas pelo engano e registre \"numero_errado\"");
  });

  it("sem nome no contato, pergunta com quem fala", () => {
    const texto = instrucoesDaMissao({ ...base, motivo: "retomar", primeiroNome: null }, { fala: "tempo_real" });
    expect(texto).toContain("pergunte com leveza com quem está falando");
  });
});
