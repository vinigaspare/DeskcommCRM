import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { IdiomaProvider, useT } from "@/lib/i18n/IdiomaProvider";

import { ProvedorDaInterfaceNova } from "./contexto-da-interface-nova";
import { VOCABULARIO_DA_INTERFACE_NOVA, fraseDaInterfaceNova } from "./vocabulario";

function arquivos(raiz: string): string[] {
  return readdirSync(raiz).flatMap((nome) => {
    const caminho = join(raiz, nome);
    if (statSync(caminho).isDirectory()) return nome === "node_modules" ? [] : arquivos(caminho);
    return /\.(tsx?)$/.test(nome) && !/\.test\./.test(nome) ? [caminho] : [];
  });
}

const codigo = ["app", "components", "lib", "hooks"]
  .flatMap((r) => arquivos(join(process.cwd(), r)))
  .filter((c) => !c.endsWith("lib/nautilus/vocabulario.ts"))
  .map((c) => readFileSync(c, "utf8"))
  .join("\n");

function comT(idioma: "pt-BR" | "es", ligada: boolean) {
  return renderHook(() => useT(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <IdiomaProvider locale={idioma}>
        <ProvedorDaInterfaceNova ligada={ligada}>{children}</ProvedorDaInterfaceNova>
      </IdiomaProvider>
    ),
  }).result.current;
}

describe("o vocabulário da interface nova", () => {
  it("toda frase trocada ainda existe no código (nada de entrada morta)", () => {
    for (const frase of Object.keys(VOCABULARIO_DA_INTERFACE_NOVA)) {
      expect(codigo.includes(JSON.stringify(frase)), frase).toBe(true);
    }
  });

  it("as frases novas não têm travessão nem o termo técnico que vieram tirar", () => {
    for (const [frase, { pt, es }] of Object.entries(VOCABULARIO_DA_INTERFACE_NOVA)) {
      for (const texto of [pt, es]) {
        expect(texto, frase).not.toMatch(/—/);
        expect(texto, frase).not.toMatch(/\b(lead|leads|tenant|tenants|webhook|webhooks|Inbox|pipeline)\b/i);
        expect(texto.trim(), frase).not.toBe("");
      }
    }
  });

  it("só troca em português e espanhol", () => {
    expect(fraseDaInterfaceNova("Novo Lead", "pt-BR")).toBe("Novo negócio");
    expect(fraseDaInterfaceNova("Novo Lead", "es")).toBe("Nuevo negocio");
    expect(fraseDaInterfaceNova("Novo Lead", "en")).toBeNull();
    expect(fraseDaInterfaceNova("Frase que não está na lista", "pt-BR")).toBeNull();
  });

  it("o useT troca com a chave ligada e deixa como era sem ela", () => {
    expect(comT("pt-BR", true)("Novo Lead")).toBe("Novo negócio");
    expect(comT("pt-BR", false)("Novo Lead")).toBe("Novo Lead");
    expect(comT("es", true)("Tenants")).toBe("Empresas");
  });
});
