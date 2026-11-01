import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { errosDoPasso, passoDoCampo, primeiroPassoComErro } from "./agente-em-passos";

describe("montar o agente em passos", () => {
  it("cada erro aparece no passo do campo", () => {
    const erros = { name: "Dê um nome", model: "Escolha o modelo", tool_ids: "Máximo de 30" };
    expect(errosDoPasso("negocio", erros)).toEqual(["Dê um nome"]);
    expect(errosDoPasso("pode", erros)).toEqual(["Máximo de 30"]);
    expect(errosDoPasso("onde", erros)).toEqual(["Escolha o modelo"]);
  });

  it("aponta o primeiro passo com erro", () => {
    expect(primeiroPassoComErro({})).toBeNull();
    expect(primeiroPassoComErro({ credential_id: "x" })).toBe("onde");
    expect(primeiroPassoComErro({ credential_id: "x", system_prompt: "y" })).toBe("negocio");
  });

  it("campo novo sem passo cai no último, e não some", () => {
    expect(passoDoCampo("campo_que_ainda_nao_existe")).toBe("onde");
  });

  it("todo campo que a validação do formulário recusa tem passo conhecido", () => {
    const codigo = readFileSync(join(process.cwd(), "app/app/ai/agents/[id]/_components/AgentForm.tsx"), "utf8");
    const campos = [...codigo.matchAll(/errors\.(\w+)\s*=/g)].map((m) => m[1]!);
    expect(campos.length).toBeGreaterThan(3);
    const conhecidos = ["name", "priority", "system_prompt", "split_max_chars", "tool_ids", "model", "credential_id"];
    for (const campo of new Set(campos)) expect(conhecidos, campo).toContain(campo);
  });
});
