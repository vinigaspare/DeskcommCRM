import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Passo 2.2 do pós-virada: a interface antiga saiu. O `app/interface-nova.css`
 * virou o CSS base, sem o marcador `[data-interface-nova]`, e nenhuma tela lê
 * a chave `interface_nova` da empresa.
 */
describe("uma interface só", () => {
  const css = readFileSync(join(process.cwd(), "app/interface-nova.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("o CSS base vale para toda tela, sem marcador", () => {
    // Regra de bloco (`@media`, `@supports`) não é seletor: o que precisa
    // começar com `html:root` é o seletor de DENTRO dela, que a varredura
    // também alcança. A base E trouxe as duas para a queda do vidro e para a
    // altura do cabeçalho por largura.
    const seletores = [...css.matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1]!.trim())
      .filter((s) => s && !s.startsWith("@"));
    expect(seletores.length).toBeGreaterThan(0);
    for (const s of seletores) {
      expect(s).not.toContain("data-interface-nova");
      for (const parte of s.split(",")) expect(parte.trim()).toMatch(/^html:root\b/);
    }
  });

  it("o CSS base é importado depois do globals.css, para vencer sem !important", () => {
    const layout = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8");
    const globais = layout.indexOf('import "./globals.css"');
    const base = layout.indexOf('import "./interface-nova.css"');
    expect(globais).toBeGreaterThan(-1);
    expect(base).toBeGreaterThan(globais);
    expect(css).not.toContain("!important");
  });
});

describe("ninguém lê a chave interface_nova", () => {
  function fontes(pasta: string): string[] {
    return readdirSync(pasta).flatMap((nome) => {
      const caminho = join(pasta, nome);
      if (statSync(caminho).isDirectory()) return fontes(caminho);
      return /\.(ts|tsx)$/.test(nome) && !/\.test\.tsx?$/.test(nome) ? [caminho] : [];
    });
  }

  it("só quem grava a chave em empresa nova a menciona", () => {
    // A coluna e o virada.mjs saem depois de uma semana sem uso (08/11/2026).
    const quemGrava = new Set(["lib/nautilus/interface-nova.ts", "lib/nautilus/empresa-nova.ts"]);
    const raiz = process.cwd();
    const leitores = ["app", "components", "lib", "hooks"]
      .flatMap((p) => fontes(join(raiz, p)))
      .map((c) => relative(raiz, c))
      .filter((c) => !quemGrava.has(c) && /interface_nova|data-interface-nova|useInterfaceNova/.test(readFileSync(join(raiz, c), "utf8")));
    expect(leitores).toEqual([]);
  });
});
