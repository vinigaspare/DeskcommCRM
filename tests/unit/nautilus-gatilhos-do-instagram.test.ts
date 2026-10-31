/**
 * Nautilus (9915): os gatilhos do Instagram nas automações. Prova o casamento
 * por palavra inteira (a lição do "contratempo" do Motor de DM), o recorte por
 * post e por origem da DM, a recusa de config torta e o registro dos gatilhos
 * e das ações no esquema das regras.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  casaAlgumaPalavra,
  eventoCasaComGatilhoDoInstagram,
  temPalavra,
} from "@/lib/automation/gatilhos-do-instagram";
import { createAutomationRuleSchema, ENTIDADE_ESPERADA_POR_GATILHO } from "@/lib/schemas/webhooks";

describe("palavra inteira", () => {
  it("casa a palavra sem caixa, acento nem pontuação", () => {
    expect(temPalavra("Quero o GUIA!", "guia")).toBe(true);
    expect(temPalavra("manda a função", "funcao")).toBe(true);
    expect(temPalavra("quero o guia, por favor", "quero o guia")).toBe(true);
  });

  it("não casa pedaço de outra palavra (o caso do contratempo)", () => {
    expect(temPalavra("que contratempo", "tempo")).toBe(false);
    expect(temPalavra("guiado", "guia")).toBe(false);
  });

  it("lista vazia casa qualquer texto; palavra só de pontuação é ignorada", () => {
    expect(casaAlgumaPalavra("qualquer coisa", [])).toBe(true);
    expect(casaAlgumaPalavra("qualquer coisa", ["?"])).toBe(true);
    expect(casaAlgumaPalavra("qualquer coisa", ["nautilus"])).toBe(false);
  });
});

describe("recorte do gatilho", () => {
  const comentario = { text: "Quero NAUTILUS", media_id: "17900000000000001" };

  it("comentário: post escolhido e palavra", () => {
    expect(eventoCasaComGatilhoDoInstagram("instagram.comment_received", { palavras: ["nautilus"] }, comentario)).toBe(true);
    expect(
      eventoCasaComGatilhoDoInstagram("instagram.comment_received", { media_ids: ["17900000000000001"], palavras: ["nautilus"] }, comentario),
    ).toBe(true);
    expect(
      eventoCasaComGatilhoDoInstagram("instagram.comment_received", { media_ids: ["17900000000000002"] }, comentario),
    ).toBe(false);
    expect(eventoCasaComGatilhoDoInstagram("instagram.comment_received", { palavras: ["guia"] }, comentario)).toBe(false);
  });

  it("DM: origem e palavra", () => {
    const resposta = { text: "amei nautilus", origem: "resposta_story" };
    expect(eventoCasaComGatilhoDoInstagram("instagram.dm_received", { origem: "resposta_story" }, resposta)).toBe(true);
    expect(eventoCasaComGatilhoDoInstagram("instagram.dm_received", { origem: "mencao_story" }, resposta)).toBe(false);
    expect(eventoCasaComGatilhoDoInstagram("instagram.dm_received", {}, { text: "oi", origem: "dm" })).toBe(true);
  });

  it("config ilegível não dispara para todo mundo", () => {
    expect(eventoCasaComGatilhoDoInstagram("instagram.comment_received", { media_ids: "todos" }, comentario)).toBe(false);
  });

  it("outros gatilhos passam direto", () => {
    expect(eventoCasaComGatilhoDoInstagram("message.received", { palavras: ["x"] }, {})).toBe(true);
  });
});

describe("esquema das regras", () => {
  const acoes = [{ type: "instagram_reply_comment", config: { respostas: ["Te mandei no direct"] } }, { type: "instagram_send_dm", config: { mensagem: "Oi {{nome}}" } }];

  it("aceita os gatilhos e as ações do Instagram", () => {
    expect(ENTIDADE_ESPERADA_POR_GATILHO["instagram.comment_received"]).toBe("contact");
    const r = createAutomationRuleSchema.safeParse({
      name: "Comentou nautilus",
      trigger_event: "instagram.comment_received",
      trigger_config: { palavras: ["nautilus"], uma_vez_por_contato: true },
      actions: acoes,
    });
    expect(r.success).toBe(true);
  });

  it("recusa config torta do gatilho", () => {
    const r = createAutomationRuleSchema.safeParse({
      name: "x",
      trigger_event: "instagram.dm_received",
      trigger_config: { origem: "story" },
      actions: [acoes[1]],
    });
    expect(r.success).toBe(false);
  });

  it("a migration cria a trava por comentário e o par evento-contato", () => {
    const sql = readFileSync("supabase/migrations/20261031010000_9915_gatilhos_do_instagram.sql", "utf8");
    expect(sql).toContain("instagram_comentarios_comment_unico");
    expect(sql).toContain("'instagram.comment_received','instagram.dm_received'");
    const baseline = readFileSync("supabase/baseline.sql", "utf8");
    expect(baseline.indexOf("instagram_comentarios_comment_unico")).toBeLessThan(baseline.indexOf("-- ---- VARREDURA anon:"));
  });
});
