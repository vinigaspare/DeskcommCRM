/**
 * NAUTILUS, base E: o que o `DESIGN.md` promete sobre os tokens, medido.
 *
 * Lê o `app/interface-nova.css` (a fonte dos valores) e mede com as funções de
 * `lib/branding`. Token trocado sem conferir o contraste reprova aqui.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PISOS, razaoDeContraste } from "@/lib/branding/contraste";
import { compor } from "@/lib/branding/rampa";
import { FUNDO_DA_BASE_E, REGUA_DA_BASE_E } from "@/lib/nautilus/base-e";

const CSS = readFileSync("app/interface-nova.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** As declarações de um bloco, pelo seletor exato. */
function bloco(seletor: string): Map<string, string> {
  const inicio = CSS.indexOf(`\n${seletor} {`);
  if (inicio === -1) throw new Error(`não achei o bloco \`${seletor}\``);
  const corpo = CSS.slice(CSS.indexOf("{", inicio) + 1, CSS.indexOf("\n}", inicio));
  return new Map(
    corpo
      .split(";")
      .map((d) => d.trim())
      .filter((d) => d.startsWith("--"))
      .map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]),
  );
}

const RAIZ = bloco("html:root");
const CLARO = bloco('html:root[data-theme="light"]');
const BRANCO = "#ffffff";
const hex = (m: Map<string, string>, token: string): string => {
  const v = m.get(token);
  if (!v || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`${token} não é hex literal: ${v}`);
  return v;
};
/** `rgba(r, g, b, a)` composto sobre uma superfície sólida. */
function sobre(rgba: string, fundo: string): string {
  const m = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(rgba);
  if (!m) throw new Error(`não é rgba: ${rgba}`);
  const cor = `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
  return compor(cor, Number(m[4]), fundo);
}

const FUNDO = hex(CLARO, "--color-bg");
const ELEVADA = hex(CLARO, "--color-surface-elevated");
const SUPERFICIES = [BRANCO, FUNDO, ELEVADA];

describe("base E: os valores que o código copia do CSS", () => {
  it("o fundo da barra do navegador é o `--color-bg` do tema claro", () => {
    expect(FUNDO_DA_BASE_E).toBe(FUNDO);
  });

  it("a régua do módulo é a régua do bloco `html:root`", () => {
    for (const [grau, cor] of Object.entries(REGUA_DA_BASE_E)) {
      expect(RAIZ.get(`--color-accent-${grau}`), `grau ${grau}`).toBe(cor);
    }
  });

  it("a régua NÃO entra no bloco do tema claro (a cor da instalação deixaria de valer)", () => {
    // `html:root[data-theme="light"]` (0,2,1) venceria o `:root:root` (0,2,0)
    // que `lib/branding/css.ts` injeta. DESIGN.md 4.1, regra 2.
    for (const token of CLARO.keys()) expect(token).not.toMatch(/^--color-accent-\d/);
  });
});

describe("base E: contraste do destaque (DESIGN.md 5.2)", () => {
  const { 100: suave, 500: azul, 600: cheio, 700: escuro } = REGUA_DA_BASE_E;

  it("branco sobre o 500 NÃO serve para texto pequeno, e por isso o preenchimento é o 600", () => {
    expect(razaoDeContraste(BRANCO, azul)).toBeLessThan(PISOS.texto);
    expect(razaoDeContraste(BRANCO, azul)).toBeGreaterThanOrEqual(PISOS.componente);
    expect(razaoDeContraste(BRANCO, cheio)).toBeGreaterThanOrEqual(PISOS.texto);
    expect(razaoDeContraste(BRANCO, escuro)).toBeGreaterThanOrEqual(PISOS.texto);
  });

  it("o 500 aparece como componente em toda superfície, no destaque suave e no trilho", () => {
    const trilho = sobre(CLARO.get("--color-trilho")!, BRANCO);
    for (const s of [...SUPERFICIES, suave, trilho]) {
      expect(razaoDeContraste(azul, s), `#0a84ff sobre ${s}`).toBeGreaterThanOrEqual(PISOS.componente);
    }
  });

  it("texto na cor de destaque: o 700 passa em toda superfície e no destaque suave", () => {
    for (const s of [...SUPERFICIES, suave]) {
      expect(razaoDeContraste(escuro, s), `#105ab0 sobre ${s}`).toBeGreaterThanOrEqual(PISOS.texto);
    }
  });
});

describe("base E: contraste do texto e dos selos (DESIGN.md 4.2 e 4.4)", () => {
  it("os três tons de texto passam de 4,5:1 em toda superfície", () => {
    for (const token of ["--color-text", "--color-text-muted", "--color-text-subtle"]) {
      for (const s of SUPERFICIES) {
        expect(razaoDeContraste(hex(CLARO, token), s), `${token} sobre ${s}`).toBeGreaterThanOrEqual(PISOS.texto);
      }
    }
  });

  it("o texto de cada selo passa de 4,5:1 sobre o fundo dele, composto em toda superfície", () => {
    for (const familia of ["success", "warning", "error", "info", "neutro"]) {
      const texto = hex(CLARO, `--color-${familia}-fg`);
      for (const s of SUPERFICIES) {
        const fundo = sobre(CLARO.get(`--color-${familia}-bg`)!, s);
        expect(razaoDeContraste(texto, fundo), `selo ${familia} sobre ${s}`).toBeGreaterThanOrEqual(PISOS.texto);
      }
    }
  });

  it("a cor cheia de cada estado aguenta texto branco pequeno", () => {
    for (const familia of ["success", "warning", "error", "info"]) {
      expect(razaoDeContraste(BRANCO, hex(CLARO, `--color-${familia}`)), familia).toBeGreaterThanOrEqual(PISOS.texto);
    }
  });

  it("o texto principal sobre o vidro (72% de branco sobre o fundo) continua legível", () => {
    const vidro = sobre(RAIZ.get("--vidro-fundo")!, FUNDO);
    expect(razaoDeContraste(hex(CLARO, "--color-text"), vidro)).toBeGreaterThanOrEqual(PISOS.texto);
    expect(razaoDeContraste(hex(CLARO, "--color-text-muted"), vidro)).toBeGreaterThanOrEqual(PISOS.texto);
  });
});
