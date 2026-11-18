// BASE E, ETAPA 8: ATIVIDADES, HISTÓRICO E EVOLUÇÃO DA IA.
//
// O que é novo nestas três telas e não tinha quem vigiasse:
//  · a fileira "Atividades | Histórico" só mostra o Histórico para quem a
//    página de lá deixa entrar, e some quando sobra uma tela só;
//  · a linha do tempo de Atividades e o Histórico agrupam por dia, na ordem em
//    que a rota devolve;
//  · o Histórico põe "Exportar CSV" no cabeçalho da casca, diz quem fez pelo
//    tipo (a rota não devolve nome) e, quando a leitura falha, diz que falhou
//    em vez de "nenhum log";
//  · a Evolução nasce com os rótulos no lugar e o número em esqueleto, e depois
//    mostra o número que a rota devolveu.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { agruparPorDia } from "@/app/app/activities/_components/ActivityReportClient";
import { FileiraDeAtividades } from "@/app/app/activities/_fileira";
import { EvolutionClient } from "@/app/app/ai/evolution/_client";
import { AuditClient, quemFez } from "@/app/app/audit/_client";
import type { AuditEntry } from "@/hooks/audit/useAuditQuery";
import { aggregateEvolution } from "@/lib/ai/evolution/aggregate";
import { apiClient } from "@/lib/api/client";
import type { LinhaDeAtividade } from "@/lib/reports/atividades";

const t = (s: string) => s;

function montar(no: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{no}</QueryClientProvider>);
}

// `NoCabecalho` só desenha dentro do lugar que a casca oferece.
let lugarNoCabecalho: HTMLElement;
beforeEach(() => {
  vi.mocked(apiClient.get).mockReset();
  lugarNoCabecalho = document.createElement("div");
  lugarNoCabecalho.setAttribute("data-cabecalho-direita", "");
  document.body.appendChild(lugarNoCabecalho);
});
afterEach(() => lugarNoCabecalho.remove());

describe("a fileira Atividades | Histórico", () => {
  it("quem pode ver o Histórico recebe os dois links, com a tela atual marcada", () => {
    render(<FileiraDeAtividades atual="historico" t={t} podeVerHistorico />);
    const nav = screen.getByRole("navigation", { name: "Telas de Atividades" });
    const links = within(nav).getAllByRole("link");
    expect(
      links.map((l) => [l.textContent, l.getAttribute("href"), l.getAttribute("aria-current")]),
    ).toEqual([
      ["Atividades", "/app/activities", null],
      ["Histórico", "/app/audit", "page"],
    ]);
  });

  it("quem não pode não vê link para lá, e a fileira de uma tela só não aparece", () => {
    const { container } = render(
      <FileiraDeAtividades atual="atividades" t={t} podeVerHistorico={false} />,
    );
    expect(container.querySelector('a[href="/app/audit"]')).toBeNull();
    expect(container.querySelector("nav")).toBeNull();
  });
});

describe("a linha do tempo de Atividades agrupa por dia", () => {
  it("mantém a ordem da rota e abre um grupo novo a cada dia", () => {
    const linha = (id: string, quando: string) => ({ id, quando }) as LinhaDeAtividade;
    const grupos = agruparPorDia([
      linha("a", "2026-11-14T15:00:00"),
      linha("b", "2026-11-14T09:00:00"),
      linha("c", "2026-11-13T18:00:00"),
    ]);
    expect(grupos.map((g) => g.itens.map((i) => i.id))).toEqual([["a", "b"], ["c"]]);
  });
});

const LOG: AuditEntry = {
  id: "l1",
  created_at: "2026-11-14T15:12:00",
  actor_user_id: "11111111-2222-3333-4444-555555555555",
  actor_api_token_id: null,
  acting_as_platform_admin: false,
  action: "pipeline.stage_created",
  resource_type: "pipeline_stage",
  resource_id: "99999999-2222-3333-4444-555555555555",
  request_id: "abcdef12-0000-0000-0000-000000000000",
  metadata: { name: "Orçamento" },
  actor_ip: null,
  actor_user_agent: null,
};

describe("o Histórico de ações", () => {
  it("diz quem fez pelo tipo, na mesma ordem de sempre", () => {
    expect(quemFez({ ...LOG, acting_as_platform_admin: true }).tipo).toBe("suporte");
    expect(quemFez(LOG)).toEqual({ tipo: "pessoa", codigo: "11111111" });
    expect(quemFez({ ...LOG, actor_user_id: null, actor_api_token_id: "aaaaaaaa-1" })).toEqual({
      tipo: "integracao",
      codigo: "token:aaaaaaaa",
    });
    expect(quemFez({ ...LOG, actor_user_id: null }).tipo).toBe("sistema");
  });

  it("lista por dia com a ação, o recurso e o detalhe, e põe Exportar CSV no cabeçalho da casca", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({
      data: [LOG, { ...LOG, id: "l2", created_at: "2026-11-13T10:00:00", action: "lead.created" }],
      meta: { has_more: false },
    });
    montar(<AuditClient />);

    const lista = await screen.findByTestId("lista-do-historico");
    expect(lista.querySelectorAll("section")).toHaveLength(2);
    expect(within(lista).getByText("pipeline.stage_created")).toBeTruthy();
    expect(within(lista).getByText("lead.created")).toBeTruthy();
    expect(within(lista).getAllByText("pipeline_stage:99999999")).toHaveLength(2);
    // O detalhe sai em "chave: valor", não mais como JSON cru (revisão visual
    // de 18/11/2026: o desenho não mostra chaves e aspas).
    expect(within(lista).getAllByText("name: Orçamento")).toHaveLength(2);
    expect(within(lista).getAllByText("Pessoa da equipe")).toHaveLength(2);

    expect(within(lugarNoCabecalho).getByRole("button", { name: "Exportar CSV" })).toBeTruthy();
    // Os filtros que a rota aceita continuam os quatro, agora com rótulo ligado.
    for (const rotulo of ["Ação contém", "Tipo de recurso", "De", "Até"]) {
      expect(screen.getByLabelText(rotulo)).toBeTruthy();
    }
  });

  it("leitura que falhou diz que falhou, e não que não há nada", async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error("boom"));
    montar(<AuditClient />);
    expect(await screen.findByTestId("historico-erro")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
    expect(screen.queryByText("Nenhum log no período.")).toBeNull();
  });

  it("período sem ação mostra o vazio", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: [], meta: { has_more: false } });
    montar(<AuditClient />);
    expect(await screen.findByText("Nenhum log no período.")).toBeTruthy();
  });
});

describe("a Evolução da IA", () => {
  const payload = aggregateEvolution({
    range: { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-11-03T00:00:00Z") },
    memoryEntries: [{ created_at: "2026-11-02T10:00:00Z", title: "Não dar desconto acima de 10%" }],
    proposalsApplied: [],
    skillInstalls: [],
    skillActivations: [
      { created_at: "2026-11-01T10:00:00Z", skill_name: "agendamento" },
      { created_at: "2026-11-03T10:00:00Z", skill_name: "agendamento" },
    ],
    routerDecisions: [],
    knowledgeSearches: [],
    stageTransitions: [],
    costCents: 286,
    inboundCount: 10,
    handoffCount: 0,
    pipelines: [],
  });

  it("nasce com os rótulos no lugar e o número em esqueleto, e depois mostra o que a rota devolveu", async () => {
    let entregar: (v: unknown) => void = () => {};
    vi.mocked(apiClient.get).mockReturnValue(
      new Promise((resolve) => {
        entregar = resolve;
      }) as never,
    );
    montar(<EvolutionClient defaultRange={{ from: "2026-11-01", to: "2026-11-03" }} />);

    // Carregando: os quatro blocos já existem, com os rótulos, sem número.
    const carregando = screen.getByTestId("evolution-carregando");
    for (const bloco of ["bloco-aprendeu", "bloco-fez", "bloco-resultado", "bloco-travando"]) {
      expect(within(carregando).getByTestId(bloco)).toBeTruthy();
    }
    expect(within(carregando).getByText("Regras que você ensinou")).toBeTruthy();
    expect(screen.queryByTestId("barras-por-dia")).toBeNull();

    entregar({ data: payload });
    const conteudo = await screen.findByTestId("evolution-conteudo");

    const aprendeu = within(conteudo).getByTestId("bloco-aprendeu");
    expect(
      within(aprendeu).getByText("Regras que você ensinou").closest("div.rounded-xl"),
    ).toHaveTextContent("1");

    // A série por dia vira barrinhas: uma por dia do período, só onde houve uso.
    const barras = within(conteudo).getAllByTestId("barras-por-dia");
    expect(barras).toHaveLength(1);
    expect(barras[0]!.children).toHaveLength(3);

    // A linha do tempo traz o título inteiro e o selo do tipo.
    const linha = within(conteudo).getByTestId("evolution-linha-do-tempo");
    expect(within(linha).getByText("Não dar desconto acima de 10%")).toBeTruthy();
    expect(within(linha).getByText("Regra que você ensinou")).toBeTruthy();

    expect(within(conteudo).getByTestId("evolution-custo")).toHaveTextContent("2,86");
  });
});
