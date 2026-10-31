import { execSync } from "node:child_process";

import { describe, expect, it } from "vitest";

// Nautilus (Etapa 3 da repaginação): um jogo de ícones só. Tela e componente
// importam de `@/lib/ui/icons` (família Phosphor); `lucide-react` não volta.
describe("um jogo de ícones", () => {
  it("nenhum arquivo de tela importa lucide-react", () => {
    const achados = execSync(
      `grep -rlE "from ['\\"]lucide-react['\\"]" app components lib hooks --include=*.ts --include=*.tsx || true`,
      { encoding: "utf8" },
    )
      .split("\n")
      .filter(Boolean);
    expect(achados).toEqual([]);
  });
});
