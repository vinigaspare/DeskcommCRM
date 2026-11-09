import { describe, expect, it } from "vitest";

import { diaNoFuso } from "./dia-no-fuso";

describe("diaNoFuso", () => {
  // 02:15 UTC de 08/11 é 23:15 de 07/11 em Brasília: o caso do React #418.
  const NOITE_EM_BRASILIA = "2026-11-08T02:15:00Z";

  it("escreve o dia da empresa, não o do servidor", () => {
    expect(diaNoFuso(NOITE_EM_BRASILIA, "pt-BR", "America/Sao_Paulo")).toBe("07/11/2026");
    expect(diaNoFuso(NOITE_EM_BRASILIA, "pt-BR", "UTC")).toBe("08/11/2026");
  });

  it("não depende do fuso de quem executa", () => {
    const antes = process.env.TZ;
    try {
      process.env.TZ = "Asia/Tokyo";
      expect(diaNoFuso(NOITE_EM_BRASILIA, "pt-BR", "America/Sao_Paulo")).toBe("07/11/2026");
    } finally {
      process.env.TZ = antes;
    }
  });

  it("fuso inválido ou ausente cai em UTC em vez de quebrar a tela", () => {
    expect(diaNoFuso(NOITE_EM_BRASILIA, "pt-BR", "Fuso/Inexistente")).toBe("08/11/2026");
    expect(diaNoFuso(NOITE_EM_BRASILIA, "pt-BR", null)).toBe("08/11/2026");
  });
});
