import { describe, expect, it } from "vitest";

import { VARIAVEIS_DA_CAMPANHA, variaveisUsadas } from "@/lib/campanhas/renderizador";

import {
  MODELOS_DE_CAMPANHA,
  faltaNoPasso,
  previaDaMensagem,
  primeiroPassoPendente,
  type ProntoDaCampanha,
} from "./campanha-em-passos";

const tudo: ProntoDaCampanha = { nome: true, envio: true, criterio: true, baseLegal: true, mensagem: true };

describe("a campanha em passos", () => {
  it("o público pede nome, envio, base legal e critério, nessa ordem", () => {
    expect(faltaNoPasso("publico", tudo)).toEqual([]);
    expect(
      faltaNoPasso("publico", { ...tudo, nome: false, envio: false, baseLegal: false, criterio: false }),
    ).toEqual(["nome", "envio", "baseLegal", "criterio"]);
  });

  it("a mensagem pede o texto; ritmo e revisar não pedem nada", () => {
    expect(faltaNoPasso("mensagem", { ...tudo, mensagem: false })).toEqual(["mensagem"]);
    expect(faltaNoPasso("ritmo", { ...tudo, mensagem: false, nome: false })).toEqual([]);
    expect(faltaNoPasso("revisar", { ...tudo, criterio: false })).toEqual([]);
  });

  it("aponta o primeiro passo que falta", () => {
    expect(primeiroPassoPendente(tudo)).toBeNull();
    expect(primeiroPassoPendente({ ...tudo, mensagem: false })).toBe("mensagem");
    expect(primeiroPassoPendente({ ...tudo, criterio: false, mensagem: false })).toBe("publico");
  });

  it("os modelos só usam variáveis que a campanha conhece e sempre com reserva no nome", () => {
    for (const m of MODELOS_DE_CAMPANHA) {
      for (const v of variaveisUsadas(m.campos.texto)) {
        expect(VARIAVEIS_DA_CAMPANHA as readonly string[], `${m.id}: ${v}`).toContain(v);
      }
      expect(m.campos.texto, m.id).toContain('{{primeiro_nome|"');
    }
  });

  it("a prévia troca as variáveis pelo cliente de exemplo e pela saudação da hora", () => {
    const manha = new Date("2026-10-31T12:00:00Z"); // 9h em São Paulo
    expect(previaDaMensagem("{{saudacao}}, {{primeiro_nome}}! Oi {{nome}}.", manha, "America/Sao_Paulo")).toBe(
      "Bom dia, Maria! Oi Maria Souza.",
    );
  });
});
