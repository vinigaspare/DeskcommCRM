import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ATRIBUTO_DA_INTERFACE_NOVA, interfaceNovaLigada } from "./interface-nova";

describe("interfaceNovaLigada", () => {
  it("só liga com true literal", () => {
    expect(interfaceNovaLigada({ interface_nova: true })).toBe(true);
    expect(interfaceNovaLigada({ interface_nova: "true" })).toBe(false);
    expect(interfaceNovaLigada({ interface_nova: 1 })).toBe(false);
    expect(interfaceNovaLigada({})).toBe(false);
    expect(interfaceNovaLigada(null)).toBe(false);
    expect(interfaceNovaLigada(undefined)).toBe(false);
    expect(interfaceNovaLigada([true])).toBe(false);
  });
});

describe("app/interface-nova.css não vaza para quem não ligou", () => {
  const css = readFileSync(join(process.cwd(), "app/interface-nova.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "");

  it("todo seletor depende do marcador da chave", () => {
    const seletores = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim()).filter(Boolean);
    expect(seletores.length).toBeGreaterThan(0);
    for (const s of seletores) {
      for (const parte of s.split(",")) expect(parte).toContain(`[${ATRIBUTO_DA_INTERFACE_NOVA}]`);
    }
  });
});
