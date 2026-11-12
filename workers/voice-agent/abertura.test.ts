/**
 * Quem atendeu a ligação que a IA fez. A primeira frase é a que o filtro de
 * chamadas do iPhone disse nas ligações reais de 10 e 11/11/2026.
 */
import { describe, expect, it } from "vitest";

import { quemAtendeu } from "./abertura";

describe("quemAtendeu", () => {
  it.each([
    "Se você disser seu nome e o motivo da ligação, eu vou ver se essa pessoa está disponível.",
    "Olá, a pessoa para quem você está ligando está usando um serviço de triagem do Google. Diga seu nome e o motivo da ligação.",
    "Por favor, informe o seu nome.",
    "Quem está ligando?",
  ])("filtro: %s", (frase) => {
    expect(quemAtendeu(frase)).toBe("filtro");
  });

  it.each([
    "A pessoa para quem você ligou não pode atender agora. Deixe sua mensagem após o sinal.",
    "Sua chamada está sendo encaminhada para a caixa de mensagens e estará sujeita a cobrança após o sinal.",
    "O telefone chamado está desligado ou fora da área de cobertura.",
    "Essa pessoa não está disponível.",
  ])("caixa postal: %s", (frase) => {
    expect(quemAtendeu(frase)).toBe("caixa_postal");
  });

  it.each(["Obrigado, aguarde.", "Só um instante."])("aguarde: %s", (frase) => {
    expect(quemAtendeu(frase)).toBe("aguarde");
  });

  it.each(["Alô?", "Oi, quem é?", "Pois não.", "Sim, sou eu, pode falar."])("pessoa: %s", (frase) => {
    expect(quemAtendeu(frase)).toBe("pessoa");
  });

  it("sem palavra nenhuma", () => {
    expect(quemAtendeu("  ... ")).toBe("nada");
  });
});
