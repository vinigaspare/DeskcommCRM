/**
 * NAUTILUS, base E: o resumo do topo do Início, escrito por regra.
 *
 * Mede a frase e as ações contra números conhecidos. O tradutor é a identidade:
 * o que se prova aqui é a regra, não o espanhol (esse é da cerca de i18n).
 */
import { describe, expect, it } from "vitest";

import { MAXIMO_DE_ACOES, resumoDoInicio } from "./resumo-do-inicio";

const t = (texto: string) => texto;
type Entrada = Parameters<typeof resumoDoInicio>[0];

function dados(parcial: Partial<Entrada> = {}): Entrada {
  return {
    periodo: "hoje",
    novos: { atual: 23, anterior: 17, falhou: false },
    esperando: { total: 18, itens: [], falhou: false, haMaisDeUmaHora: 5, semResponsavel: 6 },
    agenda: { total: 9, itens: [], falhou: false, noPeriodo: 9, aConfirmar: 9 },
    tarefas: { total: 2, itens: [], falhou: false },
    parados: { total: 4, falhou: false },
    ...parcial,
  };
}

describe("resumo do Início", () => {
  it("conta o dia como no desenho: novos com a variação, e quem espera há mais de 1 hora", () => {
    const r = resumoDoInicio(dados(), t, 35);
    expect(r.frases).toEqual([
      "23 contatos novos hoje, 35% a mais que ontem a esta hora.",
      "5 pessoas esperam há mais de 1 hora.",
      "4 negócios estão parados.",
    ]);
  });

  it("as três primeiras ações, na ordem do que mais dói, com o número no rótulo", () => {
    const r = resumoDoInicio(dados(), t, 35);
    expect(r.acoes).toHaveLength(MAXIMO_DE_ACOES);
    expect(r.acoes.map((a) => [a.id, a.rotulo, a.href])).toEqual([
      ["responder", "Responder as 18 conversas", "/app/inbox"],
      ["confirmar", "Confirmar os 9 horários de hoje", "/app/agenda"],
      ["atribuir", "Atribuir 6 conversas sem responsável", "/app/inbox"],
    ]);
  });

  it("singular não vira plural", () => {
    const r = resumoDoInicio(
      dados({
        novos: { atual: 1, anterior: 0, falhou: false },
        esperando: { total: 1, itens: [], falhou: false, haMaisDeUmaHora: 1, semResponsavel: 0 },
        agenda: { total: 1, itens: [], falhou: false, noPeriodo: 1, aConfirmar: 1 },
        parados: { total: 1, falhou: false },
      }),
      t,
      null,
    );
    expect(r.frases).toEqual(["1 contato novo hoje.", "1 pessoa espera há mais de 1 hora.", "1 negócio está parado."]);
    expect(r.acoes.map((a) => a.rotulo)).toEqual(["Responder 1 conversa", "Confirmar 1 horário de hoje", "Ver 1 negócio parado"]);
  });

  it("queda aparece como queda, e variação zero não aparece", () => {
    expect(resumoDoInicio(dados(), t, -20).frases[0]).toBe("23 contatos novos hoje, 20% a menos que ontem a esta hora.");
    expect(resumoDoInicio(dados(), t, 0).frases[0]).toBe("23 contatos novos hoje.");
  });

  it("dia calmo: diz que está calmo e não inventa ação", () => {
    const r = resumoDoInicio(
      dados({
        novos: { atual: 0, anterior: 4, falhou: false },
        esperando: { total: 0, itens: [], falhou: false, haMaisDeUmaHora: 0, semResponsavel: 0 },
        agenda: { total: 0, itens: [], falhou: false, noPeriodo: 0, aConfirmar: 0 },
        tarefas: { total: 0, itens: [], falhou: false },
        parados: { total: 0, falhou: false },
      }),
      t,
      -100,
    );
    expect(r.frases).toEqual(["Nenhum contato novo hoje.", "Ninguém esperando resposta agora."]);
    expect(r.acoes).toEqual([]);
  });

  it("gente esperando, mas ninguém há mais de 1 hora: diz isso em vez de alarmar", () => {
    const r = resumoDoInicio(dados({ esperando: { total: 3, itens: [], falhou: false, haMaisDeUmaHora: 0, semResponsavel: 0 } }), t, null);
    expect(r.frases[1]).toBe("3 conversas esperam resposta, todas há menos de 1 hora.");
  });

  it("leitura que falhou some da frase em vez de virar zero", () => {
    const r = resumoDoInicio(
      dados({ novos: { atual: 0, anterior: 0, falhou: true }, esperando: { total: 0, itens: [], falhou: true, haMaisDeUmaHora: 0, semResponsavel: 0 } }),
      t,
      null,
    );
    expect(r.frases).toEqual(["4 negócios estão parados."]);
  });

  it("na semana e no mês a frase troca o quando e a comparação", () => {
    expect(resumoDoInicio(dados({ periodo: "semana" }), t, 10).frases[0]).toBe("23 contatos novos nesta semana, 10% a mais que na semana passada.");
    expect(resumoDoInicio(dados({ periodo: "mes" }), t, 10).frases[0]).toBe("23 contatos novos neste mês, 10% a mais que no mês passado.");
  });
});
