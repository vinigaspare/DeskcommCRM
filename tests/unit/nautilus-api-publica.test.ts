// @vitest-environment node
import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CAMINHOS_DA_API, especificacaoDaApi } from "@/lib/api-publica/especificacao";
import { isPublicPath } from "@/lib/auth/public-paths";

import { assinaturaConfere } from "../../integracoes/n8n-nodes-nautilus/nodes/Nautilus/assinatura";
import { centavos, montarRequisicao, type Recurso } from "../../integracoes/n8n-nodes-nautilus/nodes/Nautilus/requisicoes";

/**
 * Nautilus: a especificação da API pública e o node do n8n que a usa. A
 * especificação sai dos schemas das rotas; aqui se confere que ela aponta para
 * rotas que existem e que o node só manda o que a rota aceita.
 */

const RAIZ = join(__dirname, "..", "..");
const UUID = "11111111-1111-4111-8111-111111111111";
const spec = especificacaoDaApi("https://crm.exemplo.com.br") as {
  paths: Record<string, Record<string, { requestBody?: unknown; parameters?: Array<{ name: string; in: string }> }>>;
};

const arquivoDaRota = (caminho: string) =>
  join(RAIZ, "app", caminho.replace("{id}", "[id]").replace("{token}", "[token]"), "route.ts");

describe("a especificação", () => {
  it("cada caminho é uma rota que existe", () => {
    for (const caminho of CAMINHOS_DA_API) expect(existsSync(arquivoDaRota(caminho)), caminho).toBe(true);
    expect(Object.keys(spec.paths).sort()).toEqual([...CAMINHOS_DA_API].sort());
  });

  it("cada caminho passa pela borda sem sessão (o token é conferido dentro da rota)", () => {
    for (const caminho of CAMINHOS_DA_API) {
      expect(isPublicPath(caminho.replace("{id}", UUID).replace("{token}", "abc12345")), caminho).toBe(true);
    }
    expect(isPublicPath("/api/v1/openapi.json")).toBe(true);
    // ⛔ CONTROLE: só o arquivo da especificação, nenhum vizinho.
    expect(isPublicPath("/api/v1/openapi.json/outra")).toBe(false);
  });

  it("os corpos vêm dos schemas das rotas (campo real, não digitado à mão)", () => {
    const corpo = (caminho: string, metodo: string) =>
      (spec.paths[caminho]![metodo]!.requestBody as { content: { "application/json": { schema: { properties: object } } } })
        .content["application/json"].schema.properties;
    expect(Object.keys(corpo("/api/v1/messages", "post"))).toEqual(expect.arrayContaining(["conversation_id", "type", "body"]));
    expect(Object.keys(corpo("/api/v1/leads/{id}", "patch"))).toEqual(expect.arrayContaining(["title", "value_cents", "tags"]));
  });
});

describe("o node do n8n", () => {
  const casos: Array<[Recurso, string, Record<string, unknown>]> = [
    ["contato", "listar", { busca: "maria", etiqueta: "vip", limite: 10 }],
    ["conversa", "abrir", { telefone: "5511999998888", nome: "Maria" }],
    ["mensagem", "enviar", { conversaId: UUID, texto: "Oi", chaveDeIdempotencia: UUID }],
    ["negocio", "atualizar", { negocioId: UUID, titulo: "Novo", valor: "1.500,90", etiquetas: "vip, quente" }],
    ["captacao", "captar", { tokenDoWebhook: "abc12345", nome: "Maria", telefone: "5511999998888", camposExtras: '{"origem":"site"}' }],
  ];

  it.each(casos)("%s.%s manda só o que a rota aceita", (recurso, operacao, parametros) => {
    const r = montarRequisicao(recurso, operacao, parametros);
    const op = spec.paths[r.caminhoDaEspecificacao]?.[r.method.toLowerCase()];
    expect(op, `${r.method} ${r.caminhoDaEspecificacao}`).toBeDefined();
    const propriedades = (
      op!.requestBody as { content?: { "application/json"?: { schema?: { properties?: object; additionalProperties?: boolean } } } }
    )?.content?.["application/json"]?.schema;
    if (r.body && !propriedades?.additionalProperties) {
      for (const campo of Object.keys(r.body)) expect(Object.keys(propriedades?.properties ?? {}), campo).toContain(campo);
    }
    const daQuery = (op!.parameters ?? []).filter((p) => p.in === "query").map((p) => p.name);
    for (const campo of Object.keys(r.qs ?? {})) expect(daQuery, campo).toContain(campo);
  });

  it("valor em reais vira centavos, com vírgula ou com ponto", () => {
    expect(centavos("1.500,90")).toBe(150090);
    expect(centavos("1500.9")).toBe(150090);
    expect(centavos("89")).toBe(8900);
    expect(() => centavos("abc")).toThrow();
  });

  it("⛔ a captação não leva o token de API; as outras levam", () => {
    expect(montarRequisicao("captacao", "captar", { tokenDoWebhook: "abc12345" }).semToken).toBe(true);
    expect(montarRequisicao("mensagem", "enviar", { conversaId: UUID, texto: "Oi" }).semToken).toBeUndefined();
  });
});

describe("o gatilho do n8n confere a assinatura do CRM (vetor de referência do guia)", () => {
  const vetor = {
    cabecalho: "t=1767225600,v1=bccb00c040649c7e2618d9cd4a3bc79ade96d5dd939c0fb11f26064c538e57a5",
    entrega: "209f529f-3a34-5ccb-9486-5e20cd48fb45",
    corpoCru:
      '{"event":"lead.created","occurred_at":"2026-01-01T00:00:00.000Z","happened_at":"2025-12-31T21:00:00.000Z","delivery_id":"209f529f-3a34-5ccb-9486-5e20cd48fb45","data":{"lead":{"id":"lead-1"}}}',
    segredo: "segredo-de-exemplo-nao-use-em-producao",
  };

  it("passa dentro da janela", () => {
    expect(assinaturaConfere({ ...vetor, agoraEmSegundos: 1767225610 })).toBe(true);
  });

  it("⛔ recusa fora da janela, corpo mexido, outra entrega e outro segredo", () => {
    expect(assinaturaConfere({ ...vetor, agoraEmSegundos: 1767225901 })).toBe(false);
    expect(assinaturaConfere({ ...vetor, corpoCru: vetor.corpoCru.replace("lead-1", "lead-2"), agoraEmSegundos: 1767225610 })).toBe(false);
    expect(assinaturaConfere({ ...vetor, entrega: "outra", agoraEmSegundos: 1767225610 })).toBe(false);
    expect(assinaturaConfere({ ...vetor, segredo: "outro", agoraEmSegundos: 1767225610 })).toBe(false);
  });
});
