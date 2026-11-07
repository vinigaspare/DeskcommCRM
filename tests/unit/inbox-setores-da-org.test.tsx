/**
 * OS SETORES DA INBOX VÊM NO ENVELOPE DA API.
 *
 * `apiClient.get` devolve o corpo inteiro, `{ data: [...] }`. O hook tratava esse
 * corpo como lista, não achava array e devolvia vazio: com setores cadastrados, a
 * Inbox não mostrava selo nem filtro. Nada reprovava, porque lista vazia é também
 * o estado legítimo do módulo desligado. Achado na prova pela tela, no crm-teste.
 *
 * O fetch é falso e o `apiClient` é o de verdade: é a passagem entre os dois que
 * estava errada.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useSetoresDaOrg } from "@/hooks/inbox/useSetoresDaOrg";

function responder(status: number, corpo: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } })),
  );
}

function renderizar(moduloLigado = true) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  );
  return renderHook(() => useSetoresDaOrg(moduloLigado), { wrapper });
}

afterEach(() => vi.unstubAllGlobals());

describe("useSetoresDaOrg", () => {
  it("entrega os setores que a rota devolveu", async () => {
    const setores = [
      { id: "s1", name: "Financeiro" },
      { id: "s2", name: "Vendas" },
    ];
    responder(200, { data: setores });
    const { result } = renderizar();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(setores);
  });

  it("módulo desligado nem pergunta: nada de 404 no console a cada abertura", async () => {
    responder(404, { error: { code: "not_found", message: "módulo desligado" } });
    const { result } = renderizar(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetch).not.toHaveBeenCalled();
    expect(result.current.data).toBeUndefined();
  });

  it("desligado com a tela aberta (404) é lista vazia, sem erro na tela", async () => {
    responder(404, { error: { code: "not_found", message: "módulo desligado" } });
    const { result } = renderizar();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([]);
  });
});
