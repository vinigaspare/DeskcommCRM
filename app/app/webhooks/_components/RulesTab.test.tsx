/**
 * A aba Automações no desenho da base E: grade de cartões, botão principal no
 * cabeçalho da casca e a faixa "Comece de um modelo".
 *
 * O que estes casos trancam:
 *  1. O botão de criar vai para o lugar que a casca oferece e abre a galeria.
 *  2. Cada cartão mostra nome, gatilho, ações e quantas vezes rodou, sem
 *     inventar número: o que aparece é o `run_count` que a lista devolve.
 *  3. O interruptor faz a mesma chamada de antes (`is_active`), e o cartão
 *     continua levando ao desenho e aos botões de editar e excluir.
 *  4. Os modelos da faixa são os do catálogo, cada um com o endereço dele.
 *  5. Lista vazia e erro de consulta são estados diferentes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import type { AutomationRuleRow } from "@/hooks/webhooks/useAutomationRules";
import { MODELOS_DE_AUTOMACAO } from "@/lib/nautilus/modelos-de-automacao";

const estado = vi.hoisted(() => ({
  regras: [] as unknown[],
  carregando: false,
  erro: false,
  mutate: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock("@/hooks/webhooks/useAutomationRules", () => ({
  useAutomationRules: () => ({
    data: estado.erro || estado.carregando ? undefined : { data: estado.regras },
    isLoading: estado.carregando,
    isError: estado.erro,
    refetch: estado.refetch,
  }),
  useUpdateAutomationRule: () => ({ mutate: estado.mutate, isPending: false }),
  useDeleteAutomationRule: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// O editor em lista e o selo de autoria têm testes próprios; aqui só a moldura.
vi.mock("./RuleEditor", () => ({ RuleEditor: () => null }));
vi.mock("@/components/operacao/SeloDeAutoria", () => ({ SeloDeAutoria: () => null }));

import { RulesTab } from "./RulesTab";

function regra(parcial: Partial<AutomationRuleRow>): AutomationRuleRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    organization_id: "00000000-0000-4000-8000-0000000000aa",
    name: "Boas-vindas",
    trigger_event: "lead.created",
    conditions: [],
    actions: [{ type: "add_tag", config: { tags: ["novo"] } }],
    trigger_config: {},
    is_active: false,
    last_run_at: null,
    run_count: 0,
    created_at: "2026-11-01T12:00:00Z",
    updated_at: "2026-11-01T12:00:00Z",
    last_change_actor_kind: null,
    last_change_at: null,
    ...parcial,
  };
}

/** `NoCabecalho` só desenha dentro do lugar que a casca oferece. */
let lugarNoCabecalho: HTMLElement;
beforeEach(() => {
  estado.regras = [];
  estado.carregando = false;
  estado.erro = false;
  estado.mutate.mockReset();
  estado.refetch.mockReset();
  lugarNoCabecalho = document.createElement("div");
  lugarNoCabecalho.setAttribute("data-cabecalho-direita", "");
  document.body.appendChild(lugarNoCabecalho);
});
afterEach(() => lugarNoCabecalho.remove());

function abrir() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RulesTab />
    </QueryClientProvider>,
  );
}

describe("aba Automações (base E)", () => {
  it("põe 'Nova automação' no cabeçalho da casca e abre a galeria de modelos", () => {
    estado.regras = [regra({})];
    abrir();
    const botao = within(lugarNoCabecalho).getByRole("button", { name: "Nova automação" });
    fireEvent.click(botao);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(document.querySelector('[data-modelo="em-branco"]')).not.toBeNull();
  });

  it("o cartão mostra gatilho, ações e a contagem que a lista devolve", () => {
    estado.regras = [
      regra({ id: "00000000-0000-4000-8000-000000000001", name: "Nunca rodou", run_count: 0 }),
      regra({ id: "00000000-0000-4000-8000-000000000002", name: "Rodou uma", run_count: 1 }),
      regra({
        id: "00000000-0000-4000-8000-000000000003",
        name: "Rodou muito",
        run_count: 52,
        is_active: true,
        actions: [
          { type: "add_tag", config: {} },
          { type: "create_task", config: {} },
        ],
      }),
    ];
    abrir();
    const cartao = (id: string) =>
      within(document.querySelector<HTMLElement>(`[data-automacao$="${id}"]`)!);
    expect(cartao("1").getByText("ainda não rodou")).toBeTruthy();
    expect(cartao("1").getByText("Quando chegar um contato pelo formulário")).toBeTruthy();
    expect(cartao("1").getByText("1 ação")).toBeTruthy();
    expect(cartao("1").getByText("Pausada")).toBeTruthy();
    expect(cartao("2").getByText("rodou 1 vez")).toBeTruthy();
    expect(cartao("3").getByText("rodou 52 vezes")).toBeTruthy();
    expect(cartao("3").getByText("2 ações")).toBeTruthy();
    expect(cartao("3").getByText("Ativa")).toBeTruthy();
  });

  it("o interruptor liga pela mesma chamada, e o cartão leva ao desenho", () => {
    const r = regra({ name: "Lembrete" });
    estado.regras = [r];
    abrir();
    fireEvent.click(screen.getByRole("switch", { name: "Ligar Lembrete" }));
    expect(estado.mutate).toHaveBeenCalledWith({ id: r.id, is_active: true }, expect.anything());
    expect(screen.getByRole("link", { name: "Abrir no designer" }).getAttribute("href")).toBe(
      `/app/webhooks/automacoes/${r.id}`,
    );
    expect(screen.getByRole("button", { name: "Editar automação" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Excluir automação" })).toBeTruthy();
  });

  it("a faixa de modelos traz cada modelo do catálogo com o endereço dele", () => {
    estado.regras = [regra({})];
    abrir();
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("[data-modelo-na-tela]"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(
      MODELOS_DE_AUTOMACAO.map((m) => `/app/webhooks/automacoes/nova?modelo=${m.id}`),
    );
  });

  it("lista vazia convida a criar; erro de consulta oferece tentar de novo", () => {
    abrir();
    expect(screen.getByText("Crie sua primeira automação")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Criar automação" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("erro de consulta não se passa por lista vazia", () => {
    estado.erro = true;
    abrir();
    expect(screen.queryByText("Crie sua primeira automação")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(estado.refetch).toHaveBeenCalled();
  });

  it("carregando desenha o esqueleto, sem cartão nem estado vazio", () => {
    estado.carregando = true;
    abrir();
    expect(document.querySelector("[data-esqueleto-das-automacoes]")).not.toBeNull();
    expect(screen.queryByText("Crie sua primeira automação")).toBeNull();
  });
});
