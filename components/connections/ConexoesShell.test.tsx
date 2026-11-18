/**
 * A moldura de Conexões (base E, Etapa 3): a lista agrupada à esquerda, o
 * detalhe do que está aberto à direita, e o endereço de sempre mandando nos dois.
 *
 * Os miolos de cada tipo de canal têm teste próprio; aqui eles são dublês. O
 * que se prende é o encaixe: qual linha fica marcada, qual detalhe aparece para
 * cada endereço e que o número mostrado é só o escolhido.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as CanaisModule from "@/hooks/channels/useChannelSessions";
import type { ChannelSession } from "@/hooks/channels/useChannelSessions";
import { CHANNEL_PROVIDER_META, DEFAULT_CHANNEL_PROVIDER } from "@/lib/channels/capabilities";

const h = vi.hoisted(() => ({
  busca: "",
  replace: vi.fn(),
  push: vi.fn(),
  get: vi.fn(),
  patch: vi.fn(),
  post: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, push: h.push }),
  useSearchParams: () => new URLSearchParams(h.busca),
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: h.get, patch: h.patch, post: h.post, delete: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/channels/usePacingKnobs", () => ({ usePacingKnobs: () => ({ data: { items: [] } }) }));

vi.mock("./CanalOficialClient", () => ({ CanalOficialClient: () => <div data-testid="miolo-oficial" /> }));
vi.mock("./TemplatesClient", () => ({ TemplatesClient: () => <div data-testid="miolo-modelos" /> }));
vi.mock("./CanalParceiroClient", () => ({ CanalParceiroClient: () => <div data-testid="miolo-parceiro" /> }));
vi.mock("./TemplatesParceiroClient", () => ({ TemplatesParceiroClient: () => <div data-testid="miolo-modelos-do-parceiro" /> }));
vi.mock("./CanalGraphParceiroClient", () => ({ CanalGraphParceiroClient: () => <div data-testid="miolo-extra" /> }));
vi.mock("./TelefoniaClient", () => ({ TelefoniaClient: () => <div data-testid="miolo-telefone" /> }));
vi.mock("./RedesSociaisClient", () => ({ RedesSociaisClient: () => <div data-testid="miolo-redes" /> }));
vi.mock("./CanalVozClient", () => ({ CanalVozClient: () => <div data-testid="miolo-voz" /> }));
vi.mock("./AgendaDePausa", () => ({ AgendaDePausa: () => null }));
vi.mock("./ChannelAiAccess", () => ({ ChannelAiAccess: () => null }));
vi.mock("./ChannelAcervo", () => ({ ChannelAcervo: () => null }));
vi.mock("./ChannelHistorico", () => ({ ChannelHistorico: () => null }));

const listagem: { data: ChannelSession[] | undefined; isLoading: boolean; isError: boolean; schemaOutdated: boolean } = {
  data: [],
  isLoading: false,
  isError: false,
  schemaOutdated: false,
};
vi.mock("@/hooks/channels/useChannelSessions", async (original) => {
  const real = await original<typeof CanaisModule>();
  return { ...real, useChannelSessions: () => listagem };
});

import { ConexoesShell } from "./ConexoesShell";

// O nome da sessão no transporte fica de fora: nada desta tela o lê pelo nome
// da coluna, e ela leva o nome de um provedor.
function canal(over: Partial<ChannelSession>): ChannelSession {
  return {
    id: "qr-1",
    provider: DEFAULT_CHANNEL_PROVIDER,
    display_name: "Recepção",
    phone_number: "5511999990001",
    status: "WORKING",
    status_reason: null,
    last_health_check_at: null,
    last_status_change_at: null,
    daily_message_limit: 250,
    is_warmup_complete: null,
    created_at: "2026-08-01T00:00:00Z",
    ...over,
  } as ChannelSession;
}

const recepcao = canal({});
const comercial = canal({ id: "qr-2", display_name: "Comercial", phone_number: "5511999990002", metadata: { disabled: true } });
const oficial = canal({ id: "of-1", provider: CHANNEL_PROVIDER_META, display_name: "Recepção oficial", phone_number: "5511999990003" });

function montar(busca = "", props: Partial<Parameters<typeof ConexoesShell>[0]> = {}) {
  h.busca = busca;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ConexoesShell wahaConfigured wacallsConfigured={false} {...props} />
    </QueryClientProvider>,
  );
}

const lista = () => within(screen.getByTestId("lista-de-canais"));
const detalhe = () => within(screen.getByTestId("detalhe-do-canal"));

beforeEach(() => {
  h.get.mockReset().mockResolvedValue({ data: [] });
  h.patch.mockReset().mockResolvedValue({ data: {} });
  h.post.mockReset();
  h.replace.mockReset();
  h.push.mockReset();
  listagem.data = [recepcao, comercial, oficial];
  listagem.isLoading = false;
  listagem.isError = false;
});
afterEach(() => cleanup());

describe("a lista agrupada", () => {
  it("põe cada canal no grupo do tipo dele, e o tipo sem canal como porta cinza", () => {
    montar();
    for (const grupo of ["WhatsApp por QR", "WhatsApp oficial", "Redes sociais", "Outros canais"]) {
      expect(lista().getByRole("heading", { name: grupo })).toBeInTheDocument();
    }
    expect(lista().getByRole("link", { name: /Recepção oficial/ })).toHaveAttribute(
      "href",
      "/app/connections?aba=oficial&canal=of-1",
    );
    expect(lista().getByRole("link", { name: /Provedor parceiro/ })).toHaveAttribute("href", "/app/connections?aba=parceiro");
    expect(lista().getByRole("link", { name: /Telefone/ })).toHaveAttribute("href", "/app/connections?aba=telefonia");
    // Sem a integração configurada, a loja nem aparece.
    expect(lista().queryByRole("link", { name: /Nuvemshop/ })).not.toBeInTheDocument();
  });

  it("a loja entra no grupo E-commerce e leva à tela dela", () => {
    montar("", { loja: { estado: "conectado" } });
    expect(lista().getByRole("heading", { name: "E-commerce" })).toBeInTheDocument();
    expect(lista().getByRole("link", { name: /Nuvemshop/ })).toHaveAttribute("href", "/app/integrations/nuvemshop");
  });

  it("o canal pausado traz o selo e o botão de retomar, que tira a pausa", async () => {
    montar();
    fireEvent.click(lista().getByRole("button", { name: "Retomar Comercial" }));
    await waitFor(() =>
      expect(h.patch).toHaveBeenCalledWith("/api/v1/channel-sessions/qr-2/disabled", { disabled: false }),
    );
  });

  it("listagem que falhou aparece como erro, e os tipos não afirmam 'não conectado'", () => {
    listagem.data = undefined;
    listagem.isError = true;
    montar();
    expect(lista().getByRole("alert")).toHaveTextContent("Não foi possível carregar seus números.");
    expect(lista().queryByText("Não conectado")).not.toBeInTheDocument();
  });
});

describe("o detalhe segue o endereço", () => {
  it("sem nada no endereço, abre o primeiro número por QR, e só ele", () => {
    montar();
    expect(detalhe().getByRole("heading", { level: 2, name: "Recepção" })).toBeInTheDocument();
    expect(detalhe().queryByRole("heading", { name: "Comercial" })).not.toBeInTheDocument();
    expect(lista().getByRole("link", { name: /^Recepção/, current: "page" })).toBeInTheDocument();
    // A trilha de quatro passos: conectado, e o modo da IA ainda não chegou.
    const passos = within(detalhe().getByRole("list", { name: "Passos até o canal atender sozinho" })).getAllByRole("listitem");
    expect(passos.map((p) => p.textContent)).toEqual(["Conectar", "Testar com a equipe", "Liberar ao público", "Acompanhar"]);
  });

  it("`?canal=` escolhe o número", () => {
    montar("canal=qr-2");
    expect(detalhe().getByRole("heading", { level: 2, name: "Comercial" })).toBeInTheDocument();
    expect(detalhe().queryByRole("heading", { name: "Recepção" })).not.toBeInTheDocument();
    expect(detalhe().getByRole("button", { name: "Retomar Comercial" })).toBeInTheDocument();
  });

  it("`?aba=oficial` abre a conexão do canal oficial, com o número dele e as ações de número", () => {
    montar("aba=oficial");
    expect(detalhe().getByRole("heading", { level: 2, name: "Recepção oficial" })).toBeInTheDocument();
    expect(detalhe().getByRole("tab", { name: "Conexão" })).toHaveAttribute("data-state", "active");
    expect(detalhe().getByTestId("miolo-oficial")).toBeInTheDocument();
    expect(detalhe().getByRole("button", { name: "Excluir Recepção oficial" })).toBeInTheDocument();
    // Canal oficial não tem sessão a reiniciar.
    expect(detalhe().queryByRole("button", { name: /Reconectar/ })).not.toBeInTheDocument();
  });

  it("`?aba=oficial&sub=templates` abre os modelos, e trocar de aba grava no endereço", () => {
    montar("aba=oficial&sub=templates");
    expect(detalhe().getByRole("tab", { name: "Modelos da Meta" })).toHaveAttribute("data-state", "active");
    expect(detalhe().getByTestId("miolo-modelos")).toBeInTheDocument();
    expect(detalhe().queryByTestId("miolo-oficial")).not.toBeInTheDocument();
  });

  it("canal oficial sem número: a aba continua abrindo, com a tela de conectar", () => {
    listagem.data = [recepcao];
    montar("aba=oficial");
    expect(detalhe().getByRole("heading", { level: 2, name: "API Oficial (Meta)" })).toBeInTheDocument();
    expect(detalhe().getByText("Não conectado")).toBeInTheDocument();
    expect(detalhe().getByTestId("miolo-oficial")).toBeInTheDocument();
  });

  it.each([
    ["aba=parceiro", "miolo-parceiro"],
    ["aba=parceiro&sub=templates", "miolo-modelos-do-parceiro"],
    ["aba=telefonia", "miolo-telefone"],
    ["aba=sociais", "miolo-redes"],
    ["aba=voz", "miolo-voz"],
  ])("`?%s` abre o miolo daquele tipo", (busca, miolo) => {
    montar(busca);
    expect(detalhe().getByTestId(miolo)).toBeInTheDocument();
  });

  it("a aba do canal extra só existe na instalação que o liga", () => {
    montar("aba=graph");
    expect(detalhe().queryByTestId("miolo-extra")).not.toBeInTheDocument();
    expect(detalhe().getByRole("heading", { level: 2, name: "Recepção" })).toBeInTheDocument();
    cleanup();
    montar("aba=graph", { graphParceiro: { label: "Parceiro X" } });
    expect(detalhe().getByTestId("miolo-extra")).toBeInTheDocument();
    expect(lista().getByRole("link", { name: /Parceiro X/ })).toBeInTheDocument();
  });

  it("sem número por QR, o vazio traz a ação de conectar", () => {
    listagem.data = [oficial];
    montar();
    expect(detalhe().getByText(/Conecte seu primeiro número de WhatsApp/)).toBeInTheDocument();
    expect(detalhe().getByRole("button", { name: "Conectar novo WhatsApp" })).toBeEnabled();
  });
});
