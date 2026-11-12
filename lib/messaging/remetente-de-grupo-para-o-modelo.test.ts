/**
 * O rótulo do participante de grupo que vai ao modelo leva só o nome (ou
 * "Participante N"), nunca o telefone. O rótulo da tela continua com telefone.
 */
import { describe, expect, it } from "vitest";

import {
  numerarParticipantes,
  rotuloDoRemetente,
  rotuloDoRemetenteParaModelo,
} from "./remetente-de-grupo";

describe("rótulo do participante para o modelo", () => {
  it("com nome: só o nome, sem telefone", () => {
    const r = { name: "Dona", phone: "+5511999990000" };
    expect(rotuloDoRemetenteParaModelo(r, 1)).toBe("Dona");
    // Controle: a tela segue mostrando o telefone.
    expect(rotuloDoRemetente(r)).toBe("Dona · +5511999990000");
  });

  it("sem nome: Participante N, e nunca o telefone", () => {
    const r = { name: null, phone: "+5511999990000" };
    expect(rotuloDoRemetenteParaModelo(r, 3)).toBe("Participante 3");
    expect(rotuloDoRemetenteParaModelo(r)).toBe("Participante");
  });

  it("a numeração segue a ordem de aparição e repete para o mesmo participante", () => {
    const numero = numerarParticipantes();
    expect(numero({ name: null, phone: "+5511900000001" })).toBe(1);
    expect(numero({ name: null, phone: "+5511900000002" })).toBe(2);
    expect(numero({ name: "Ana", phone: "+5511900000001" })).toBe(1);
    expect(numero({ name: null, phone: null, lid: "123456789" })).toBe(3);
  });
});
