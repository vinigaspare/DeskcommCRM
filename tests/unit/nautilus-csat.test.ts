// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { AGRADECIMENTO_PADRAO, PERGUNTA_PADRAO, configCsat, resumoDasNotas } from "@/lib/csat/config";

/**
 * Nautilus: a pesquisa de satisfação ao encerrar. A captura da nota é do banco
 * (gatilho da migration 9901, provado contra o Postgres do servidor de teste);
 * aqui fica o que se decide sem banco e a amarração do baseline.
 */

describe("configCsat", () => {
  it("desligada por padrão, com os textos padrão", () => {
    expect(configCsat({})).toEqual({ ativo: false, pergunta: PERGUNTA_PADRAO, agradecimento: AGRADECIMENTO_PADRAO });
    expect(configCsat(null)).toEqual({ ativo: false, pergunta: PERGUNTA_PADRAO, agradecimento: AGRADECIMENTO_PADRAO });
  });

  it("⛔ só o booleano true liga", () => {
    expect(configCsat({ csat: { ativo: "true" } }).ativo).toBe(false);
    expect(configCsat({ csat: { ativo: 1 } }).ativo).toBe(false);
    expect(configCsat({ csat: "lixo" }).ativo).toBe(false);
    expect(configCsat({ csat: { ativo: true } }).ativo).toBe(true);
  });

  it("texto vazio ou quebrado volta ao padrão", () => {
    const c = configCsat({ csat: { ativo: true, pergunta: "   ", agradecimento: 42 } });
    expect(c.pergunta).toBe(PERGUNTA_PADRAO);
    expect(c.agradecimento).toBe(AGRADECIMENTO_PADRAO);
    expect(configCsat({ csat: { pergunta: " De 1 a 5? " } }).pergunta).toBe("De 1 a 5?");
  });

  it("os textos padrão seguem o estilo do WhatsApp: sem ponto final", () => {
    for (const texto of [PERGUNTA_PADRAO, AGRADECIMENTO_PADRAO]) {
      for (const linha of texto.split("\n")) expect(linha.endsWith(".")).toBe(false);
    }
  });
});

describe("resumoDasNotas", () => {
  it("média com uma casa e satisfeitos = notas 4 e 5", () => {
    expect(resumoDasNotas([5, 4, 3, 1])).toEqual({
      respostas: 4,
      media: 3.3,
      satisfeitosPct: 50,
      distribuicao: [1, 0, 1, 1, 1],
    });
  });

  it("sem resposta não inventa número", () => {
    expect(resumoDasNotas([])).toEqual({ respostas: 0, media: null, satisfeitosPct: null, distribuicao: [0, 0, 0, 0, 0] });
  });

  it("⛔ nota fora de 1 a 5 não entra na conta", () => {
    expect(resumoDasNotas([0, 6, 5]).respostas).toBe(1);
  });
});

describe("o banco: migration 9901 × baseline", () => {
  const RAIZ = join(__dirname, "..", "..");
  const migration = readFileSync(
    join(RAIZ, "supabase/migrations/20261029220000_9901_pesquisa_de_satisfacao.sql"),
    "utf8",
  );
  const baseline = readFileSync(join(RAIZ, "supabase/baseline.sql"), "utf8");

  it("o corpo da migration está no baseline, sem diferença, antes da VARREDURA anon", () => {
    const corpo = migration.split("\n").slice(2).join("\n");
    const onde = baseline.indexOf(corpo);
    expect(onde).toBeGreaterThan(0);
    expect(onde).toBeLessThan(baseline.indexOf("-- ---- VARREDURA anon:"));
  });

  it("a nota marca o episódio encerrado, que é o que faz fn_service_inbound sair cedo", () => {
    expect(migration).toContain("new.service_revision := v_revisao");
    expect(baseline).toMatch(/m\.direction <> 'inbound' or m\.service_revision is not null then return/);
  });
});

describe("todo caminho de encerrar manda a pesquisa", () => {
  const RAIZ = join(__dirname, "..", "..");
  const ler = (arquivo: string) => readFileSync(join(RAIZ, arquivo), "utf8");

  it("o botão: a rota [id]/close chama a pesquisa", () => {
    expect(ler("app/api/v1/conversations/[id]/close/route.ts")).toContain("enviarPesquisaAoEncerrar(");
  });

  it("o lote encerra pela própria rota [id]/close, então herda a pesquisa", () => {
    const lote = ler("app/api/v1/conversations/bulk/route.ts");
    expect(lote).toMatch(/case "close":\s*return fecharUmaConversa\(requestDoItem\(id, "\/close"/);
  });

  it("a API pública (PATCH status=closed) manda em nome de quem encerrou ou do dono", () => {
    const handler = ler("app/api/v1/conversations/_handler.ts");
    const trecho = handler.slice(handler.indexOf('if (input.status === "closed") {'));
    expect(trecho).toContain('ctx.actor.type === "user" ? ctx.actor.id : donoAntes');
    expect(trecho).toContain("enviarPesquisaAoEncerrar(");
  });
});
