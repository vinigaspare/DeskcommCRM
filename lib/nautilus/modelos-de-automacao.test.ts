import { describe, expect, it } from "vitest";

import { desenhoDaRegra, validarDesenho } from "@/lib/automation/desenho-da-regra";
import { createAutomationRuleSchema } from "@/lib/schemas/webhooks";

import { MODELOS_DE_AUTOMACAO, modeloDeAutomacao } from "./modelos-de-automacao";

const ID = "11111111-1111-4111-8111-111111111111";

/** O que a pessoa escolhe no desenho: todo id em branco vira um id de verdade. */
function preenchido<T>(valor: T): T {
  return JSON.parse(JSON.stringify(valor), (chave, v) =>
    v === "" && /(_id|^agent_id)$/.test(chave) ? ID : v,
  ) as T;
}

describe("os modelos prontos de automação", () => {
  it("têm ids únicos e são achados pelo id", () => {
    const ids = MODELOS_DE_AUTOMACAO.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(modeloDeAutomacao("negocio-ganho")?.nome).toBe("Negócio ganho vira cliente");
    expect(modeloDeAutomacao("nao-existe")).toBeNull();
    expect(modeloDeAutomacao(null)).toBeNull();
  });

  it.each(MODELOS_DE_AUTOMACAO.map((m) => [m.id, m] as const))(
    "%s: preenchido o que falta, o servidor aceita a regra",
    (_id, modelo) => {
      const regra = preenchido(modelo.regra);
      const lido = createAutomationRuleSchema.safeParse({
        name: modelo.nome,
        trigger_event: regra.trigger_event,
        trigger_config: regra.trigger_config ?? {},
        conditions: regra.conditions,
        actions: regra.actions,
      });
      expect(lido.success, JSON.stringify(lido.error?.issues)).toBe(true);
    },
  );

  it.each(MODELOS_DE_AUTOMACAO.map((m) => [m.id, m] as const))(
    "%s: o desenho abre com o gatilho e todas as ações",
    (_id, modelo) => {
      const desenho = desenhoDaRegra(modelo.regra);
      expect(desenho.caixas.filter((c) => c.data.kind === "acao")).toHaveLength(modelo.regra.actions.length);
      const regra = preenchido(modelo.regra);
      const validado = validarDesenho({ nome: modelo.nome, desenho: desenhoDaRegra(regra), regraGravada: regra });
      expect(validado.ok, JSON.stringify(validado.problemas)).toBe(true);
    },
  );

  it("sem o número escolhido, o desenho não deixa salvar (o teste acima não passa à toa)", () => {
    const modelo = modeloDeAutomacao("faltou-remarcar")!;
    const validado = validarDesenho({ nome: modelo.nome, desenho: desenhoDaRegra(modelo.regra), regraGravada: modelo.regra });
    expect(validado.ok).toBe(false);
  });

  it("quem precisa escolher algo no desenho diz o quê", () => {
    for (const m of MODELOS_DE_AUTOMACAO) {
      const temIdEmBranco = JSON.stringify(m.regra).includes('_id":""');
      if (temIdEmBranco) expect(m.falta, m.id).not.toBeNull();
    }
  });
});
