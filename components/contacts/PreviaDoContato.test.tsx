/**
 * O RESUMO DO CONTATO ao lado da lista (base E).
 *
 * Mede o que a gaveta promete: o negócio aberto, a próxima tarefa, a última
 * conversa e a porta para a ficha inteira; e que os selos de bloqueio e de LGPD
 * aparecem nela como aparecem na lista.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { PreviaDoContato } from "./PreviaDoContato";
import type { Contact } from "@/lib/types/contacts";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useLocaleDeData: () => undefined }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/channels/SeletorDeCanalParaConversa", () => ({
  useConversaNovaComEscolhaDeCanal: () => ({
    iniciarConversa: vi.fn(),
    abrindo: false,
    seletor: null,
  }),
}));
vi.mock("@/components/voice/DialButton", () => ({ DialButton: () => null }));
vi.mock("@/components/contacts/TimelineView", () => ({ TimelineView: () => null }));
vi.mock("@/hooks/tasks/useTasks", () => ({
  useTasks: () => ({
    carregando: false,
    falhou: false,
    tarefas: [
      { id: "t-2", title: "Mandar proposta", due_date: "2026-11-20T15:00:00.000Z" },
      { id: "t-1", title: "Ligar para tirar dúvidas", due_date: "2026-11-16T15:30:00.000Z" },
    ],
  }),
}));
vi.mock("@/components/contacts/dados-da-ficha", async (original) => ({
  ...(await original<typeof import("./dados-da-ficha")>()),
  useNegociosDoCliente: () => ({
    isLoading: false,
    isError: false,
    data: [
      {
        id: "l-ganho",
        title: "Limpeza",
        status: "won",
        value_cents: 28000,
        currency: "BRL",
        updated_at: "2026-11-01T10:00:00.000Z",
        stage_changed_at: null,
        closed_at: "2026-11-01T10:00:00.000Z",
        funil: "Vendas",
        etapa: "Ganho",
        relacionado: false,
      },
      {
        id: "l-aberto",
        title: "Implante",
        status: "open",
        value_cents: 480000,
        currency: "BRL",
        updated_at: "2026-11-07T10:00:00.000Z",
        stage_changed_at: "2026-11-07T10:00:00.000Z",
        closed_at: null,
        funil: "Vendas",
        etapa: "Orçamento",
        relacionado: false,
      },
    ],
  }),
}));

const CONTATO = {
  id: "c-1",
  organization_id: "org-1",
  name: "Carla Mendes",
  display_name: null,
  email: "carla@exemplo.com",
  email_normalized: "carla@exemplo.com",
  phone_number: "+5511965432109",
  cpf_hash: null,
  birthdate: null,
  is_blocked: false,
  is_personal: false,
  blocked_reason: null,
  is_anonymized: false,
  anonymized_at: null,
  is_merged_into: null,
  merged_at: null,
  consent: {},
  tags: ["implante"],
  source: "google_ads",
  source_metadata: {},
  custom_fields: {},
  created_at: "2026-11-02T10:00:00.000Z",
  updated_at: "2026-11-02T10:00:00.000Z",
  last_activity_at: null,
  first_service_at: null,
  ai_opt_out: false,
  conversa: {
    id: "conv-1",
    preview: "Posso reservar sua avaliação?",
    last_message_at: "2026-11-07T12:00:00.000Z",
    unread: 0,
  },
} satisfies Contact;

function abrir(contato: Contact | null, onFechar = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PreviaDoContato contato={contato} onFechar={onFechar} />
    </QueryClientProvider>,
  );
  return onFechar;
}

// O jsdom não traz `matchMedia`, e a folha pergunta a largura ao receber o dedo.
beforeAll(() => {
  vi.stubGlobal(
    "matchMedia",
    (consulta: string) =>
      ({
        matches: true,
        media: consulta,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
});
afterAll(() => vi.unstubAllGlobals());
afterEach(() => cleanup());

describe("PreviaDoContato", () => {
  it("sem contato escolhido, a gaveta não existe", () => {
    abrir(null);
    expect(screen.queryByTestId("previa-do-contato")).toBeNull();
  });

  it("mostra o negócio aberto, a tarefa que vence primeiro, a última conversa e a porta da ficha", () => {
    abrir(CONTATO);
    const gaveta = within(screen.getByTestId("previa-do-contato"));

    expect(gaveta.getByRole("heading", { name: /Carla Mendes/ })).toBeInTheDocument();
    // A origem com nome de gente, e não o valor da coluna.
    expect(gaveta.getByText("Origem: Anúncio do Google")).toBeInTheDocument();

    // Só o negócio ABERTO entra no resumo; o ganho fica na aba Negócios.
    const negocio = gaveta.getByRole("link", { name: /Implante/ });
    expect(negocio).toHaveAttribute("href", "/app/leads/l-aberto");
    expect(gaveta.queryByRole("link", { name: /Limpeza/ })).toBeNull();

    expect(gaveta.getByText("Ligar para tirar dúvidas")).toBeInTheDocument();
    expect(gaveta.queryByText("Mandar proposta")).toBeNull();
    expect(gaveta.getByText("Posso reservar sua avaliação?")).toBeInTheDocument();

    expect(gaveta.getByRole("link", { name: "Abrir conversa" })).toHaveAttribute(
      "href",
      "/app/inbox?id=conv-1",
    );
    expect(gaveta.getByRole("link", { name: "Abrir ficha" })).toHaveAttribute(
      "href",
      "/app/contacts/c-1",
    );
  });

  it("contato bloqueado e anonimizado leva os mesmos selos da lista", () => {
    abrir({
      ...CONTATO,
      is_blocked: true,
      is_anonymized: true,
      conversa: undefined,
      phone_number: null,
    });
    const gaveta = within(screen.getByTestId("previa-do-contato"));
    expect(gaveta.getByText("Bloqueado")).toBeInTheDocument();
    expect(gaveta.getByText("Anonimizado")).toBeInTheDocument();
    // Sem conversa e sem telefone não há por onde falar: nenhum botão morto.
    expect(gaveta.queryByRole("link", { name: "Abrir conversa" })).toBeNull();
    expect(gaveta.queryByRole("button", { name: "Iniciar conversa" })).toBeNull();
  });

  it("fechar pela gaveta avisa a página", async () => {
    const user = userEvent.setup();
    const onFechar = abrir(CONTATO);
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(onFechar).toHaveBeenCalledTimes(1);
  });
});
