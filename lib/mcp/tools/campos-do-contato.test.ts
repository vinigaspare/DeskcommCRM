import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
// A conferência tem o seu próprio teste; aqui ela aceita tudo, e o que se
// mede é o filtro por escopo e tipo e a gravação.
vi.mock("../conferencia-de-campos", () => ({
  conferirCamposPersonalizados: vi.fn(
    async (_ctx: unknown, _alvo: unknown, campos: Record<string, unknown>) => ({
      custom_fields: campos,
      recusados: [],
    }),
  ),
}));

import { crmUpdateContactFields } from "./contacts";

const ORG = "22222222-0000-4000-8000-000000000001";
const CONTATO = "22222222-0000-4000-8000-000000000002";

function contexto(opts: { anonimizado?: boolean } = {}) {
  const gravado: { custom_fields?: Record<string, unknown> } = {};
  const funis = [
    {
      settings: {
        fields: [
          { key: "catarina_classificacao_e_detalhe", type: "textarea", escopo: "contato" },
          { key: "catarina_texto_resposta_do_lead", type: "text", escopo: "contato" },
          { key: "data_da_defesa", type: "date", escopo: "contato" },
          { key: "valor_do_card", type: "text" },
        ],
      },
    },
  ];
  const supabase = {
    from: (tabela: string) => {
      if (tabela === "crm_pipelines") {
        return {
          select: () => ({
            eq: () =>
              Promise.resolve({ data: funis.map((f) => ({ id: "p1", ...f })), error: null }),
          }),
        };
      }
      const leitura = {
        eq: () => leitura,
        maybeSingle: () =>
          Promise.resolve({
            data: { custom_fields: { quiz: "sim" }, is_anonymized: opts.anonimizado === true },
            error: null,
          }),
      };
      return {
        select: () => leitura,
        update: (valor: { custom_fields: Record<string, unknown> }) => {
          gravado.custom_fields = valor.custom_fields;
          const escrita = {
            eq: () => escrita,
            then: (r: (v: unknown) => void) => r({ error: null }),
          };
          return escrita;
        },
      };
    },
  };
  return {
    gravado,
    ctx: {
      supabase,
      organizationId: ORG,
      requestId: "r",
      actor: { type: "ai_agent", id: "run", agent_id: null },
    } as unknown as Parameters<typeof crmUpdateContactFields.handler>[1],
  };
}

describe("crm_update_contact_fields", () => {
  it("grava só os campos de texto do contato e devolve os recusados", async () => {
    const { ctx, gravado } = contexto();
    const r = await crmUpdateContactFields.handler(
      {
        contact_id: CONTATO,
        custom_fields: {
          catarina_classificacao_e_detalhe: " MQL: defendeu, quer começar em março ",
          data_da_defesa: "2026-12-10",
          valor_do_card: "x",
        },
      },
      ctx,
    );
    expect(r).toEqual({
      gravado: true,
      campos: ["catarina_classificacao_e_detalhe"],
      campos_nao_gravados: ["data_da_defesa", "valor_do_card"],
    });
    expect(gravado.custom_fields).toEqual({
      quiz: "sim",
      catarina_classificacao_e_detalhe: "MQL: defendeu, quer começar em março",
    });
  });

  it("contato anonimizado não recebe nada", async () => {
    const { ctx, gravado } = contexto({ anonimizado: true });
    const r = await crmUpdateContactFields.handler(
      { contact_id: CONTATO, custom_fields: { catarina_texto_resposta_do_lead: "dissertação" } },
      ctx,
    );
    expect(r).toMatchObject({ gravado: false });
    expect(gravado.custom_fields).toBeUndefined();
  });
});
