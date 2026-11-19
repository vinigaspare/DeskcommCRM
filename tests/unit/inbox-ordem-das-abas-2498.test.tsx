/**
 * A ORDEM DAS ABAS DO INBOX — só a ordem muda (#2498, e de novo no lote 4).
 *
 * ─── Lote 4 da revisão visual da base E ────────────────────────────────────
 *
 * O dono revogou a seção 16.6 do DESIGN.md: a fila cabe numa linha, como no
 * desenho aprovado, na ordem do desenho (Fila, Minhas, Automático, Todas), e o
 * passado (Fechadas, Arquivadas) saiu da linha para "Mostrar", no painel
 * "Filtros". A ordem de #2498 (Automático primeiro) deu lugar à do desenho.
 * Os controles abaixo continuam os mesmos: só a ordem e o lugar mudaram.
 *
 * ─── O defeito ─────────────────────────────────────────────────────────────
 *
 * "Automático" ficava FORA da faixa, no fim dela, depois de "Arquivadas" — o
 * valor que o operador mais olha era o último, atrás de dois passados. A ordem
 * pedida pela issue é a do trabalho: primeiro o que o robô conduz, depois a
 * fila de quem precisa de gente, depois o histórico.
 *
 * ─── O que este arquivo trava ──────────────────────────────────────────────
 *
 * A ordem NOVA renderizada na tela, e nada além dela. Os controles ao redor
 * são o que torna a troca inofensiva, e cada um vira caso próprio porque cada
 * um teria um sintoma silencioso se sumisse:
 *
 *   - rótulos e `value` — um valor novo nasceria `?filter=` que a rota não lê;
 *   - permissões (`visibleInboxTabs`) — reordenar filtrando de novo esconderia
 *     "Todas" de quem tem direito a vê-la;
 *   - contadores — o badge lê `counts` por CHAVE (`fila`, `automatico`, …), e
 *     a ordem nova não muda quem conta o quê;
 *   - as seis na mesma quantidade — uma aba perdida na remontagem do array não
 *     quebra nada visível para quem já estava na primeira.
 */
import { readFileSync } from "node:fs";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InboxFilters, visibleInboxTabs, type InboxFiltersValue } from "@/components/inbox/InboxFilters";
import type { ActiveOrg } from "@/lib/auth/types";

const activeOrgRef: { current: ActiveOrg | null } = { current: null };

vi.mock("@/hooks/auth/AuthProvider", () => ({
  useAuth: () => ({ activeOrg: activeOrgRef.current }),
}));
vi.mock("@/hooks/channels/useChannelSessions", () => ({
  useChannelSessions: () => ({ data: [] }),
  channelLabel: () => "canal",
}));
vi.mock("@/hooks/inbox/useConversationTags", () => ({
  useConversationTagVocabulary: () => ({ data: [] }),
}));
vi.mock("@/hooks/contacts/useContactTagVocabulary", () => ({
  useContactTagVocabulary: () => ({ data: [] }),
}));
// Uma contagem POR ABA, para o caso de contadores poder acusar uma troca de
// chave: `automatico` é a da "Automático", `fila` é a da "Fila".
vi.mock("@/hooks/inbox/useConversationCounts", () => ({
  useConversationCounts: () => ({
    data: { fila: 3, mine: 2, all: 5, automatico: 7, closed: 4, archived: 1 },
  }),
}));

const VALUE: InboxFiltersValue = { tab: "ai", search: "", onlyUnread: false };

/** O rótulo de cada aba, sem o contador que vem colado no `textContent`. */
function abasRenderizadas(): string[] {
  return screen
    .getAllByRole("tab")
    .map((el) => (el.textContent ?? "").replace(/\d+$/, "").trim());
}

beforeEach(() => {
  activeOrgRef.current = { orgId: "org-1", name: "Org", role: "manager", visibility_mode: "all" };
});
afterEach(cleanup);

describe("as abas na ordem do desenho (lote 4)", () => {
  it("a linha: Fila, Minhas, Automático, Todas — nessa ordem", () => {
    render(<InboxFilters value={VALUE} onChange={() => {}} />);
    expect(abasRenderizadas()).toEqual(["Fila", "Minhas", "Automático", "Todas"]);
  });

  it("os VALUES e os rótulos são os MESMOS de antes, só reordenados", () => {
    // Pares lidos da FONTE, e não da tela: `value` é o que a rota recebe
    // (`?filter=ai`) e nenhum deles é exposto como atributo no `TabsTrigger`.
    // Um par trocado de rótulo nasceria um filtro que a rota não lê, e um par
    // a mais nasceria uma aba que ninguém tem contador — por isso os 6, um por
    // um, na ordem nova.
    const fonte = readFileSync("components/inbox/InboxFilters.tsx", "utf8");
    const pares = [...fonte.matchAll(/\{\s*value:\s*"(\w+)",\s*label:\s*"([^"]+)"\s*\}/g)].map(
      ([, value, label]) => `${value}=${label}`,
    );
    expect(pares).toEqual([
      "unassigned=Fila",
      "mine=Minhas",
      "ai=Automático",
      "all=Todas",
      "closed=Fechadas",
      "archived=Arquivadas",
    ]);
  });

  it("cada aba continua com o SEU contador (nada trocou de chave)", () => {
    render(<InboxFilters value={VALUE} onChange={() => {}} />);
    expect(screen.getByRole("tab", { name: /^Automático/ })).toHaveTextContent("7");
    expect(screen.getByRole("tab", { name: /^Fila/ })).toHaveTextContent("3");
    expect(screen.getByRole("tab", { name: /^Minhas/ })).toHaveTextContent("2");
    expect(screen.getByRole("tab", { name: /^Todas/ })).toHaveTextContent("5");
  });

  it("o passado leva o SEU contador no selo (Fechadas 4, Arquivadas 1)", () => {
    const { rerender } = render(<InboxFilters value={{ ...VALUE, tab: "closed" }} onChange={() => {}} />);
    expect(screen.getByRole("button", { name: /^Fechadas 4:/ })).toBeInTheDocument();
    rerender(<InboxFilters value={{ ...VALUE, tab: "archived" }} onChange={() => {}} />);
    expect(screen.getByRole("button", { name: /^Arquivadas 1:/ })).toBeInTheDocument();
  });
});

describe("só a ordem muda — as permissões continuam quem eram", () => {
  it("manager vê as seis, com 'Todas' no meio", () => {
    expect(visibleInboxTabs("manager", "all")).toEqual([
      "unassigned",
      "mine",
      "ai",
      "all",
      "closed",
      "archived",
    ]);
  });

  it("agent em modo own* segue SEM 'Todas' — e com as outras cinco na ordem nova", () => {
    // A regra de visão é filtrar, não reordenar: quem perde 'all' perde só ela,
    // e a ordem que sobra é a mesma que todo mundo vê.
    expect(visibleInboxTabs("agent", "own")).toEqual([
      "unassigned",
      "mine",
      "ai",
      "closed",
      "archived",
    ]);
  });

  it("agent com visibility 'all' tem as seis, 'Todas' na posição dela", () => {
    expect(visibleInboxTabs("agent", "all")).toEqual([
      "unassigned",
      "mine",
      "ai",
      "all",
      "closed",
      "archived",
    ]);
  });

  it("a aba ativa continua podendo ser QUALQUER uma das seis", () => {
    // Uma da linha fica ativa na linha; uma do passado aparece no selo, e a
    // linha fica sem ativa.
    const { rerender } = render(<InboxFilters value={{ ...VALUE, tab: "all" }} onChange={() => {}} />);
    expect(screen.getByRole("tab", { selected: true }).textContent ?? "").toMatch(/^Todas/);
    rerender(<InboxFilters value={{ ...VALUE, tab: "closed" }} onChange={() => {}} />);
    expect(screen.queryByRole("tab", { selected: true })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Fechadas/ })).toBeInTheDocument();
  });
});
