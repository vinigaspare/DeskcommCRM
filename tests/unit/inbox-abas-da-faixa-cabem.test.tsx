/**
 * CATRACA — a fila da Inbox numa linha, e nenhuma aba perdida (#2745, lote 4).
 *
 * ## A história
 *
 * Em #2745 as SEIS abas não cabiam na coluna de 272px (padrão da faixa `xl`,
 * janela de 1280px; a coluna arrasta de 240 a 520, `LIMITES_LISTA` em
 * `lib/inbox/larguras-do-inbox.ts`): a faixa rolava 191px e "Fechadas" e
 * "Arquivadas" ficavam atrás da seta. O conserto de então foi quebrar a faixa
 * em duas linhas (`flex-wrap`), e a seção 16.6 do DESIGN.md gravou isso.
 *
 * No lote 4 da revisão visual o dono revogou a 16.6: a fila cabe numa linha,
 * como no desenho aprovado. A linha leva QUATRO abas, na ordem do desenho
 * (Fila, Minhas, Automático, Todas), no controle segmentado de vidro; o
 * passado (Fechadas, Arquivadas) foi para "Mostrar", no painel "Filtros". Com
 * "Automático" e os contadores as quatro pedem uns 450px de coluna (conta no
 * comentário da faixa, em `InboxFilters.tsx`): na de 272px a faixa ROLA de
 * propósito e abre centrada na ativa.
 *
 * ## O que esta catraca trava
 *
 * Classe e estrutura, não pixel: o jsdom não tem motor de layout. Ela pega as
 * regressões textuais baratas: a faixa voltar a quebrar em duas linhas, uma
 * aba do passado voltar para a linha, ou uma aba sumir de vez (a saída fácil
 * para "não cabe" é encurtar rótulo ou tirar aba, e "Automático" é contrato).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import {
  InboxFilters,
  visibleInboxTabs,
  type InboxFiltersValue,
} from "@/components/inbox/InboxFilters";

vi.mock("@/hooks/auth/AuthProvider", () => ({
  useAuth: () => ({
    activeOrg: { orgId: "org-1", name: "Org", role: "manager", visibility_mode: "all" },
  }),
}));
vi.mock("@/hooks/channels/useChannelSessions", () => ({
  channelLabel: (c: { display_name: string }) => c.display_name,
  useChannelSessions: () => ({ data: [] }),
}));
vi.mock("@/hooks/inbox/useConversationTags", () => ({
  useConversationTagVocabulary: () => ({ data: [] }),
}));
vi.mock("@/hooks/contacts/useContactTagVocabulary", () => ({
  useContactTagVocabulary: () => ({ data: [] }),
}));
// Contagens de 2 dígitos, como numa instalação viva: elas ALARGAM a aba.
vi.mock("@/hooks/inbox/useConversationCounts", () => ({
  useConversationCounts: () => ({
    data: { fila: 47, automatico: 12, mine: 8, all: 130, closed: 25, archived: 9 },
  }),
}));

const VALUE: InboxFiltersValue = { tab: "ai", search: "", onlyUnread: false };

afterEach(cleanup);

function faixa(): HTMLElement {
  const list = screen.getByRole("tablist");
  expect(list, "a faixa de abas não renderizou").toBeTruthy();
  return list;
}

function abrirFiltros() {
  fireEvent.click(screen.getByRole("button", { name: /^Filtros/ }));
  return screen.getByRole("dialog", { name: "Filtros" });
}

describe("faixa da Inbox — uma linha só, nenhuma aba perdida (lote 4)", () => {
  it("a faixa é UMA linha que rola: sem `flex-wrap`, com `overflow-x-auto`", () => {
    render(<InboxFilters value={VALUE} onChange={() => {}} />);
    const classes = faixa().className.split(/\s+/);
    expect(classes, "a faixa voltou a quebrar em duas linhas (DESIGN.md 16.6 revogada)").not.toContain(
      "flex-wrap",
    );
    expect(classes).toContain("flex-nowrap");
    expect(classes, "sem rolagem a ponta direita some sem aviso").toContain("overflow-x-auto");
  });

  it("a faixa é o trilho do controle segmentado, cinza dentro do cartão no computador", () => {
    render(<InboxFilters value={VALUE} onChange={() => {}} />);
    expect(faixa().className).toContain("ds-trilho");
    expect(faixa()).toHaveAttribute("data-trilho-no-cartao");
  });

  it("a linha tem as QUATRO do desenho, na ordem, com os rótulos inteiros", () => {
    render(<InboxFilters value={VALUE} onChange={() => {}} />);
    expect(within(faixa()).getAllByRole("tab").map((a) => a.textContent?.replace(/\s+/g, ""))).toEqual([
      "Fila47",
      "Minhas8",
      "Automático12",
      "Todas130",
    ]);
  });

  it("Fechadas e Arquivadas não sumiram: moram em \"Mostrar\", no painel, com contador", () => {
    render(<InboxFilters value={VALUE} onChange={() => {}} />);
    expect(screen.queryByRole("tab", { name: /Fechadas|Arquivadas/ })).not.toBeInTheDocument();
    const painel = abrirFiltros();
    // O seletor mostra a aba da linha em que a pessoa está (aqui, Automático).
    const mostrar = within(painel).getByRole("combobox", { name: "Mostrar" });
    expect(mostrar).toHaveTextContent("Automático");
  });

  it("escolher o passado não muda o FILTRO: com tab=archived o selo diz onde se está", () => {
    const onChange = vi.fn();
    render(<InboxFilters value={{ ...VALUE, tab: "archived" }} onChange={onChange} />);
    // Nenhuma aba da linha fica ativa…
    expect(within(faixa()).queryByRole("tab", { selected: true })).not.toBeInTheDocument();
    // …e o selo diz qual lista é, com o contador, e volta para a linha.
    const selo = screen.getByRole("button", { name: /^Arquivadas 9: Voltar para Fila/ });
    // "Filtros" conta o passado como um filtro ligado.
    expect(screen.getByRole("button", { name: /^Filtros/ })).toHaveTextContent("1");
    fireEvent.click(selo);
    expect(onChange).toHaveBeenCalledWith({ ...VALUE, tab: "unassigned" });
  });

  it("sair do passado volta para a aba da linha em que a pessoa estava", () => {
    const onChange = vi.fn();
    const { rerender } = render(<InboxFilters value={{ ...VALUE, tab: "mine" }} onChange={onChange} />);
    rerender(<InboxFilters value={{ ...VALUE, tab: "closed" }} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /^Fechadas 25: Voltar para Minhas/ }));
    expect(onChange).toHaveBeenCalledWith({ ...VALUE, tab: "mine" });
  });

  it("as permissões e os valores das seis seguem iguais", () => {
    expect(visibleInboxTabs("manager", "all")).toEqual([
      "unassigned",
      "mine",
      "ai",
      "all",
      "closed",
      "archived",
    ]);
  });
});
