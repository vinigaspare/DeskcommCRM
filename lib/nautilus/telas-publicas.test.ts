/**
 * Nautilus (Etapa 12): quem liga o visual novo nas telas públicas.
 *
 * Decisão do Vinicius (1/11/2026): as telas sem empresa (login, cadastro,
 * recuperação, convite, avisos de conta e de erro) ganham o visual novo para
 * todos; a central de ajuda e o descadastro, que têm empresa, só quando ela
 * ligou a chave. Este teste lê o código e trava as duas metades.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ler = (arquivo: string) => readFileSync(join(process.cwd(), arquivo), "utf8");
const MARCADOR = "<MarcadorDaInterfaceNova />";

describe("o visual novo nas telas públicas", () => {
  it.each([
    "app/(public)/layout.tsx",
    "app/account-suspended/page.tsx",
    "app/acesso-revogado/page.tsx",
    "app/support-ended/page.tsx",
    "app/not-found.tsx",
    "app/500/page.tsx",
    "app/503/page.tsx",
    "app/team/accept-invite/[token]/page.tsx",
    // Etapa 13: o admin da plataforma também não é de uma empresa.
    "app/admin/(protected)/layout.tsx",
    "app/admin/forbidden/page.tsx",
  ])("%s: sem empresa, o marcador vale para todos", (arquivo) => {
    const codigo = ler(arquivo);
    expect(codigo).toContain(MARCADOR);
    expect(codigo).not.toMatch(/&&\s*<MarcadorDaInterfaceNova/);
  });

  it.each(["app/ajuda/[org]/page.tsx", "app/ajuda/[org]/[slug]/page.tsx", "app/descadastro/[token]/page.tsx"])(
    "%s: com empresa, o marcador segue a chave dela",
    (arquivo) => {
      expect(ler(arquivo)).toMatch(/(empresa\.interfaceNova|interfaceNova)\s*&&\s*<MarcadorDaInterfaceNova \/>/);
    },
  );

  it("a central de ajuda lê a chave da empresa", () => {
    expect(ler("app/ajuda/_dados.ts")).toContain("interfaceNova: interfaceNovaLigada(o.settings)");
  });
});
