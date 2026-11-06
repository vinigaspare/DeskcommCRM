import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as PropostaDeDado from "@/lib/contacts/proposta-de-dado";

/**
 * A PROPOSTA DE DADO NASCE COM A CONVERSA DE ORIGEM QUANDO HÁ TURNO.
 *
 * O trecho é o que o cliente escreveu, e a policy de leitura decide quem o lê pela
 * conversa da linha. Sem esse vínculo ela só pode olhar as conversas do contato.
 */
const { audit, proporDadoDoContato } = vi.hoisted(() => ({
  audit: vi.fn(async (_entrada: unknown) => undefined),
  proporDadoDoContato: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({ audit }));
vi.mock("@/lib/contacts/proposta-de-dado", async (original) => ({
  ...(await original<typeof PropostaDeDado>()),
  proporDadoDoContato,
}));

const { crmProposeContactField } = await import("@/lib/mcp/tools/contacts");

const ORG = "11111111-1111-4111-8111-111111111111";
const CONTATO = "33333333-3333-4333-8333-333333333333";
const OUTRO = "44444444-4444-4444-8444-444444444444";
const CONVERSA = "55555555-5555-4555-8555-555555555555";

function clienteQueDevolve(resposta: { data: unknown; error: unknown }) {
  const filtros: Array<[string, unknown]> = [];
  const tabelas: string[] = [];
  const cadeia: Record<string, unknown> = {};
  cadeia.select = () => cadeia;
  cadeia.eq = (coluna: string, valor: unknown) => {
    filtros.push([coluna, valor]);
    return cadeia;
  };
  cadeia.order = () => cadeia;
  cadeia.limit = () => cadeia;
  cadeia.maybeSingle = async () => resposta;
  return {
    filtros,
    tabelas,
    from: (tabela: string) => {
      tabelas.push(tabela);
      return cadeia;
    },
  };
}

async function propor(ctx: Record<string, unknown>, contato = CONTATO) {
  await crmProposeContactField.handler(
    { contact_id: contato, campo: "email", valor: "a@exemplo.test", trecho: "meu e-mail é a@exemplo.test" },
    {
      organizationId: ORG,
      role: "agent",
      actor: { type: "ai_agent", id: "run-1", agent_id: null, role: "agent" },
      apiTokenId: "tok",
      requestId: "req-1",
      ...ctx,
    } as never,
  );
  return proporDadoDoContato.mock.calls[0]?.[1] as { conversationId?: string | null };
}

describe("crm_propose_contact_field grava a conversa de origem", () => {
  beforeEach(() => {
    audit.mockClear();
    proporDadoDoContato.mockReset();
    proporDadoDoContato.mockResolvedValue({ criada: true, id: "p1", valorAnterior: null });
  });

  it("no turno do contato, leva a conversa mais recente dele, filtrando pela organização", async () => {
    const supabase = clienteQueDevolve({ data: { id: CONVERSA }, error: null });
    const dados = await propor({ supabase, contatoDoTurno: CONTATO });
    expect(dados.conversationId).toBe(CONVERSA);
    expect(supabase.tabelas).toEqual(["conversations"]);
    expect(supabase.filtros).toContainEqual(["organization_id", ORG]);
    expect(supabase.filtros).toContainEqual(["contact_id", CONTATO]);
  });

  it("fora de turno, nasce sem conversa e nem pergunta ao banco", async () => {
    const supabase = clienteQueDevolve({ data: { id: CONVERSA }, error: null });
    const dados = await propor({ supabase });
    expect(dados.conversationId).toBeNull();
    expect(supabase.tabelas).toEqual([]);
  });

  it("contato diferente do turno não herda a conversa do turno", async () => {
    const supabase = clienteQueDevolve({ data: { id: CONVERSA }, error: null });
    const dados = await propor({ supabase, contatoDoTurno: OUTRO });
    expect(dados.conversationId).toBeNull();
    expect(supabase.tabelas).toEqual([]);
  });

  it("falha de leitura não derruba a proposta", async () => {
    const supabase = clienteQueDevolve({ data: null, error: { message: "falhou" } });
    const dados = await propor({ supabase, contatoDoTurno: CONTATO });
    expect(dados.conversationId).toBeNull();
    expect(proporDadoDoContato).toHaveBeenCalledTimes(1);
  });
});
