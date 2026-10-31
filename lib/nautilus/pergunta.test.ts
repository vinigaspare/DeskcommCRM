import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PONTOS_DE_IA } from "@/lib/ai/pontos/registro";

import { PROPOSITO_DA_PERGUNTA, mensagensDaPergunta, pedidoSchema, sistemaDaPergunta } from "./pergunta";

describe("a barra Peça ou procure", () => {
  it("só aceita pergunta de 2 a 500 caracteres", () => {
    expect(pedidoSchema.safeParse({ pergunta: "a" }).success).toBe(false);
    expect(pedidoSchema.safeParse({ pergunta: "quem está esperando?" }).success).toBe(true);
    expect(pedidoSchema.safeParse({ pergunta: "x".repeat(501) }).success).toBe(false);
  });

  it("o prompt manda usar só os dados, não agir e responder na língua de quem pergunta", () => {
    const pt = sistemaDaPergunta("pt-BR");
    expect(pt).toContain("Use SÓ os DADOS");
    expect(pt).toContain("Você não executa ações");
    expect(pt).toContain("português do Brasil");
    expect(sistemaDaPergunta("es")).toContain("espanhol");
  });

  it("a pergunta vai separada dos dados", () => {
    const [m] = mensagensDaPergunta("o que tenho hoje?", {
      agora: "2026-10-31T12:00:00-03:00",
      hoje: {} as never,
      negocios: [],
      conversas: [],
    });
    expect(m!.content).toMatch(/^DADOS \(lidos agora do CRM\):/);
    expect(m!.content).toContain("PERGUNTA DA EQUIPE:\no que tenho hoje?");
  });

  it("só leitura: a chamada ao modelo não leva ferramenta nenhuma", () => {
    const codigo = readFileSync(join(process.cwd(), "lib/nautilus/pergunta.ts"), "utf8");
    const chamada = codigo.slice(codigo.indexOf("runModelCall(getSkillsPool()"));
    expect(chamada).not.toMatch(/^\s*tools\s*:/m);
    expect(codigo).not.toMatch(/\btool\(/);
  });

  it("o ponto de IA está no registro, com o arquivo que chama", () => {
    const ponto = PONTOS_DE_IA.find((p) => p.id === PROPOSITO_DA_PERGUNTA);
    expect(ponto?.emissor).toBe("lib/nautilus/pergunta.ts");
  });
});
