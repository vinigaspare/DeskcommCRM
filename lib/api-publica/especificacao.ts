/**
 * NAUTILUS: A ESPECIFICAÇÃO DA API PÚBLICA (OpenAPI 3.1).
 *
 * Cobre as rotas que aceitam token de servidor (`Authorization: Bearer dsk_…`)
 * e que uma integração usa no dia a dia: listar contatos, abrir conversa, mandar
 * mensagem, atualizar negócio, a captação por webhook de entrada e o aviso que o
 * CRM manda para fora (webhook de saída). É a base do node do n8n
 * (`integracoes/n8n-nodes-nautilus`).
 *
 * Os corpos e filtros saem dos MESMOS schemas zod que as rotas usam para validar
 * (`z.toJSONSchema`, lado da entrada): se a rota mudar o que aceita, a
 * especificação muda junto, sem ninguém lembrar de editar um arquivo à parte.
 * O teste `nautilus-api-publica` confere que cada caminho daqui existe como rota.
 */
import { z } from "zod";

import {
  contactListQuerySchema,
  openConversationWithContactSchema,
  sendMessageSchema,
  updateLeadSchema,
} from "@/lib/schemas";

type JsonSchema = Record<string, unknown>;

function corpo(schema: z.ZodType): JsonSchema {
  const { $schema: _s, ...resto } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonSchema;
  return resto;
}

/** Os filtros de uma listagem viram parâmetros de query, um por campo. */
function parametrosDeQuery(schema: z.ZodType): JsonSchema[] {
  const s = corpo(schema) as { properties?: Record<string, JsonSchema>; required?: string[] };
  return Object.entries(s.properties ?? {}).map(([nome, def]) => ({
    name: nome,
    in: "query",
    required: (s.required ?? []).includes(nome),
    schema: def,
  }));
}

const ERRO = {
  description: "Erro no formato `{ error: { code, message } }`.",
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: { code: { type: "string" }, message: { type: "string" } },
          },
        },
      },
    },
  },
};

const RESPOSTAS_DE_ERRO = {
  "401": { ...ERRO, description: "Token ausente, inválido ou revogado." },
  "403": { ...ERRO, description: "O token não tem o escopo que a rota pede." },
  "422": { ...ERRO, description: "Dados inválidos: `error.details` diz o campo." },
};

const OK = (descricao: string) => ({
  description: descricao,
  content: { "application/json": { schema: { type: "object", properties: { data: {} } } } },
});

/** O escopo do token que cada rota exige (`lib/api/auth-dual.ts`). */
export const ESCOPOS_DA_API = {
  "mcp:read": "Ler contatos e conversas.",
  "mcp:write": "Mandar mensagem, abrir conversa e atualizar negócio.",
} as const;

export const CAMINHOS_DA_API = [
  "/api/v1/contacts",
  "/api/v1/conversations/open-with-contact",
  "/api/v1/messages",
  "/api/v1/leads/{id}",
  "/api/v1/webhooks/in/{token}",
] as const;

export function especificacaoDaApi(urlBase: string): JsonSchema {
  const tokenComEscopo = (escopo: keyof typeof ESCOPOS_DA_API) => [{ token: [escopo] }];
  return {
    openapi: "3.1.0",
    info: {
      title: "Nautilus CRM: API pública",
      version: "1.0.0",
      description:
        "Crie o token em Configurações › API Tokens e mande no cabeçalho " +
        "`Authorization: Bearer dsk_…`. A empresa sai do token, nunca do corpo. " +
        "Toda resposta de sucesso vem em `{ data }`.",
    },
    servers: [{ url: urlBase.replace(/\/$/, "") }],
    components: {
      securitySchemes: {
        token: {
          type: "http",
          scheme: "bearer",
          description: `Token de servidor (dsk_…). Escopos: ${Object.entries(ESCOPOS_DA_API)
            .map(([e, d]) => `${e} (${d})`)
            .join("; ")}.`,
        },
      },
    },
    paths: {
      "/api/v1/contacts": {
        get: {
          operationId: "listarContatos",
          summary: "Lista contatos, com busca e filtro por etiqueta",
          security: tokenComEscopo("mcp:read"),
          parameters: parametrosDeQuery(contactListQuerySchema),
          responses: { "200": OK("Contatos e o cursor da próxima página."), ...RESPOSTAS_DE_ERRO },
        },
      },
      "/api/v1/conversations/open-with-contact": {
        post: {
          operationId: "abrirConversa",
          summary: "Abre (ou devolve) a conversa com um contato, pelo id ou pelo telefone",
          security: tokenComEscopo("mcp:write"),
          requestBody: { required: true, content: { "application/json": { schema: corpo(openConversationWithContactSchema) } } },
          responses: { "200": OK("A conversa."), ...RESPOSTAS_DE_ERRO },
        },
      },
      "/api/v1/messages": {
        post: {
          operationId: "mandarMensagem",
          summary: "Manda uma mensagem numa conversa",
          description:
            "Mande `Idempotency-Key` (uuid) para repetir a chamada sem mandar duas vezes. " +
            "Conversa nova no WhatsApp comece pelo contato: o CRM não inicia conversa fria.",
          security: tokenComEscopo("mcp:write"),
          parameters: [
            { name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: { required: true, content: { "application/json": { schema: corpo(sendMessageSchema) } } },
          responses: { "201": OK("A mensagem criada."), ...RESPOSTAS_DE_ERRO },
        },
      },
      "/api/v1/leads/{id}": {
        patch: {
          operationId: "atualizarNegocio",
          summary: "Atualiza um negócio (título, valor, etiquetas, campos, responsável)",
          security: tokenComEscopo("mcp:write"),
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
          requestBody: { required: true, content: { "application/json": { schema: corpo(updateLeadSchema) } } },
          responses: { "200": OK("O negócio atualizado."), ...RESPOSTAS_DE_ERRO },
        },
      },
      "/api/v1/webhooks/in/{token}": {
        post: {
          operationId: "captarLead",
          summary: "Captação de lead por webhook de entrada",
          description:
            "O token do caminho é o da fonte de entrada criada na tela Webhooks, e ele já diz " +
            "a empresa, o funil e a etapa. O corpo é o formulário: nome, telefone, e-mail e os campos " +
            "configurados no webhook. Não usa o cabeçalho Authorization.",
          security: [],
          parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    phone: { type: "string" },
                    email: { type: "string" },
                  },
                  additionalProperties: true,
                },
              },
            },
          },
          responses: { "200": OK("O lead criado ou atualizado."), "404": { ...ERRO, description: "Token desconhecido." } },
        },
      },
    },
    webhooks: {
      avisoDaAutomacao: {
        post: {
          summary: "O que o CRM manda na ação \"Avisar outro sistema (webhook)\" das automações",
          description:
            "Assinado no cabeçalho `X-Webhook-Signature` (HMAC-SHA256 com o segredo da ação). " +
            "O guia completo está em docs/integracao/webhooks-de-saida.md.",
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["event", "occurred_at", "happened_at", "delivery_id", "data"],
                  properties: {
                    event: { type: "string", examples: ["lead.created"] },
                    occurred_at: { type: "string", format: "date-time" },
                    happened_at: { type: "string", format: "date-time" },
                    delivery_id: { type: "string", format: "uuid" },
                    data: { type: "object" },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Qualquer 2xx confirma a entrega." } },
        },
      },
    },
  };
}
