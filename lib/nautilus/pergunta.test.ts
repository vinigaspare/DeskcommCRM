import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PONTOS_DE_IA } from "@/lib/ai/pontos/registro";

import { PROPOSITO_DA_PERGUNTA, mensagensDaPergunta, pedidoSchema, quemFalouPorUltimo, semMarkdown, sistemaDaPergunta } from "./pergunta";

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
      esperando_alguem_da_equipe: { total: 0, mais_antigas_primeiro: [] },
      tarefas_de_hoje: {} as never,
      agenda_de_hoje: {} as never,
      negocios_parados_ha_mais_de_3_dias: {} as never,
      avisos_abertos: {} as never,
      vendas_do_mes: {} as never,
      negocios: [],
      etapas: [],
      tipos_de_agendamento: [],
      etiquetas_da_empresa: [],
      conversas_recentes: [],
    });
    expect(m!.content).toMatch(/^DADOS \(lidos agora do CRM\):/);
    expect(m!.content).toContain("PERGUNTA DA EQUIPE:\no que tenho hoje?");
  });

  it("o modelo só recebe as ferramentas de proposta, que não executam nada (Bloco 3)", () => {
    const codigo = readFileSync(join(process.cwd(), "lib/nautilus/pergunta.ts"), "utf8");
    const chamada = codigo.slice(codigo.indexOf("runModelCall(getSkillsPool()"));
    const ferramentas = [...chamada.matchAll(/^\s*tools\s*:\s*(\w+)/gm)].map((m) => m[1]);
    expect(ferramentas).toEqual(["FERRAMENTAS_DE_PROPOSTA"]);
    // Nenhuma ferramenta definida aqui: as de proposta moram em pedido-de-acao.ts,
    // cujo teste prende que nenhuma tem `execute`.
    expect(codigo).not.toMatch(/\btool\(/);
  });

  it("o ponto de IA está no registro, com o arquivo que chama", () => {
    const ponto = PONTOS_DE_IA.find((p) => p.id === PROPOSITO_DA_PERGUNTA);
    expect(ponto?.emissor).toBe("lib/nautilus/pergunta.ts");
  });

  it("o prompt aponta a lista de quem espera e pede texto sem markdown", () => {
    const pt = sistemaDaPergunta("pt-BR");
    expect(pt).toContain("esperando_alguem_da_equipe");
    expect(pt).toContain("sem markdown");
  });

  it("diz quem falou por último", () => {
    expect(quemFalouPorUltimo("2026-10-31T10:00:00Z", "2026-10-31T09:00:00Z")).toBe("cliente");
    expect(quemFalouPorUltimo("2026-10-31T08:00:00Z", "2026-10-31T09:00:00Z")).toBe("empresa");
    expect(quemFalouPorUltimo("2026-10-31T08:00:00Z", null)).toBe("cliente");
    expect(quemFalouPorUltimo(null, null)).toBe("ninguém");
  });

  it("tira markdown da resposta antes da tela", () => {
    expect(semMarkdown("A conversa com **Carol Alves** é a mais antiga.")).toBe("A conversa com Carol Alves é a mais antiga.");
    expect(semMarkdown("## Hoje\n- Hostinger\n- *Spoleto*")).toBe("Hoje\nHostinger\nSpoleto");
    expect(semMarkdown("3 * 4 = 12")).toBe("3 * 4 = 12");
  });
});
