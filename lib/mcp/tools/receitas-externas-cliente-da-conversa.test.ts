/**
 * `crm_consultar_receita` numa conversa com cliente: a receita só lê as linhas
 * do cliente da conversa, pela coluna que a conexão diz identificar o cliente,
 * com os valores do cadastro do contato do turno. Sem essa coluna, ou numa
 * receita que não separa os dados por pessoa, ela não roda na conversa.
 *
 * Fora da conversa (sem `contatoDoTurno`), nada muda: o controle está no fim.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ abrirAcesso: vi.fn() }));
vi.mock("@/lib/external-db/acesso", () => ({ abrirAcesso: mocks.abrirAcesso }));

import { validarConsultaDeReceita } from "@/lib/external-db/receitas/validador";
import type { McpContext } from "@/lib/mcp/types";

import { crmConsultarReceita } from "./receitas-externas";

const CONEXAO_ID = "11111111-1111-4111-8111-111111111111";
const INSTANCIA_TABELA = "55555555-5555-4555-8555-555555555555";
const INSTANCIA_LOJA = "66666666-6666-4666-8666-666666666666";

const FIXOS_TABELA = {
  tabela: "clientes",
  coluna_id: "id",
  coluna_titulo: "nome",
  campos: [{ chave: "saldo", rotulo: "Saldo", coluna: "saldo", tipo: "numero", filtro: "nenhum" }],
};

const LINHA_DA_CONEXAO = {
  id: CONEXAO_ID,
  db_type: "mysql",
  max_rows: 50,
  receitas: [
    { id: INSTANCIA_TABELA, receita: "tabela-direta", rotulo: "Clientes", descricao: "", fixos: FIXOS_TABELA, ativa: true },
    { id: INSTANCIA_LOJA, receita: "woocommerce-produtos", rotulo: "Loja", descricao: "", fixos: { prefixo: "wp_" }, ativa: true },
  ],
};

const executarReceita = vi.fn(async (_consulta: { sql: string; valores: unknown[]; colunasPorTabela: Record<string, string[]> }) => ({
  colunas: ["id", "titulo"],
  linhas: [] as unknown[],
  truncado: false,
}));
const colunasDaTabela = vi.fn(async (_schema: string, _tabela: string) => new Set(["id", "nome", "saldo", "telefone"]));

function acessoCom(chaveDoCliente: { coluna: string; tipo: "phone" | "email" } | null) {
  return {
    ok: true,
    conexao: { chaveDoCliente },
    dialeto: { executarReceita, colunasDaTabela, schemaDasReceitas: () => "loja" },
  };
}

/** Dublê: a conexão vem de `external_db_connections`, o contato de `contacts`. */
function ctxDe(contatoDoTurno: string | undefined) {
  const tabelaPara = (tabela: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () =>
        tabela === "external_db_connections"
          ? { data: LINHA_DA_CONEXAO, error: null }
          : { data: { phone_number: "+5511999998888", email: null }, error: null },
    };
    return chain;
  };
  return {
    organizationId: "org-1",
    role: "agent",
    actor: { type: "ai_agent", id: "agent-1" },
    apiTokenId: "tok-1",
    requestId: "req-1",
    supabase: { from: tabelaPara },
    ...(contatoDoTurno ? { contatoDoTurno } : {}),
  } as unknown as McpContext;
}

const EXECUTAR = { acao: "executar" as const, connection_id: CONEXAO_ID, instancia_id: INSTANCIA_TABELA, busca: {} };

beforeEach(() => {
  executarReceita.mockClear();
  colunasDaTabela.mockClear();
  mocks.abrirAcesso.mockReset();
});

describe("crm_consultar_receita na conversa com cliente", () => {
  it("conexão sem a coluna do cliente: não roda e ensina, sem tocar o banco externo", async () => {
    mocks.abrirAcesso.mockResolvedValue(acessoCom(null));
    const r = (await crmConsultarReceita.handler(EXECUTAR, ctxDe("contato-1"))) as Record<string, unknown>;
    expect(r.erro).toBe("conexao_sem_identificador_do_cliente");
    expect(String(r.mensagem)).toMatch(/equipe confirma/);
    expect(executarReceita).not.toHaveBeenCalled();
  });

  it("com a coluna configurada, a leitura sai presa ao telefone do contato do turno", async () => {
    mocks.abrirAcesso.mockResolvedValue(acessoCom({ coluna: "telefone", tipo: "phone" }));
    const r = (await crmConsultarReceita.handler(EXECUTAR, ctxDe("contato-1"))) as Record<string, unknown>;
    expect(r.erro).toBeUndefined();
    const consulta = executarReceita.mock.calls[0]![0];
    expect(consulta.sql).toContain("t.`telefone` in (?, ?, ?)");
    expect(consulta.valores).toEqual(expect.arrayContaining(["+5511999998888", "5511999998888", "11999998888"]));
    // O valor vai por marcador, nunca no texto do SQL.
    expect(consulta.sql).not.toContain("5511999998888");
    // A coluna do cliente entra na conferência de colunas liberadas.
    expect(consulta.colunasPorTabela.clientes).toContain("telefone");
    // O SQL montado continua passando pela segunda trava.
    expect(() => validarConsultaDeReceita(consulta.sql, ["clientes"])).not.toThrow();
  });

  it("tabela da receita sem a coluna do cliente: recusa em vez de ler sem o filtro", async () => {
    mocks.abrirAcesso.mockResolvedValue(acessoCom({ coluna: "telefone", tipo: "phone" }));
    colunasDaTabela.mockResolvedValueOnce(new Set(["id", "nome", "saldo"]));
    const r = (await crmConsultarReceita.handler(EXECUTAR, ctxDe("contato-1"))) as Record<string, unknown>;
    expect(r.erro).toBe("tabela_sem_identificador_do_cliente");
    expect(executarReceita).not.toHaveBeenCalled();
  });

  it("receita de catálogo publicado (WooCommerce): segue rodando na conversa, sem coluna do cliente", async () => {
    // O SQL dela só lê produto publicado: não há linha de pessoa a restringir.
    mocks.abrirAcesso.mockResolvedValue(acessoCom(null));
    const r = (await crmConsultarReceita.handler(
      { ...EXECUTAR, instancia_id: INSTANCIA_LOJA, busca: { termos: ["camisa"] } },
      ctxDe("contato-1"),
    )) as Record<string, unknown>;
    expect(r.erro).toBeUndefined();
    expect(executarReceita).toHaveBeenCalledTimes(1);
    expect(executarReceita.mock.calls[0]![0].sql).toContain("post_status");
    expect(executarReceita.mock.calls[0]![0].valores).toContain("publish");
  });

  it("CONTROLE: fora da conversa, a receita roda como antes, sem filtro do cliente", async () => {
    mocks.abrirAcesso.mockResolvedValue(acessoCom(null));
    const r = (await crmConsultarReceita.handler(EXECUTAR, ctxDe(undefined))) as Record<string, unknown>;
    expect(r.erro).toBeUndefined();
    const consulta = executarReceita.mock.calls[0]![0];
    expect(consulta.sql).not.toContain("telefone");
  });
});
