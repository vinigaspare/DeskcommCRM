/**
 * O EDITOR EM TELA PRÓPRIA, PELA URL (base E, Etapa 3).
 *
 * O editor ocupa a tela no lugar da biblioteca sem rota nova: `?nova=1` e
 * `?editar=<id>` na mesma página. O que se mede aqui é o contrato com o
 * histórico do navegador, que nenhum teste de tela enxerga:
 *
 *   - abrir por clique EMPILHA uma entrada, e sair volta UMA página;
 *   - quem chegou por link direto não volta página nenhuma: a URL só perde o
 *     parâmetro;
 *   - o "voltar" do navegador (a URL que muda sozinha) fecha o editor;
 *   - o link só abre a edição para quem pode editar, e o `?modelo=` antigo
 *     continua valendo.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let busca = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(busca) }));

import type { MessageTemplate } from "@/hooks/inbox/useMessageTemplates";
import { useEditorNaUrl } from "./useEditorNaUrl";

const MEU = { id: "1", title: "Meu", body: "Oi", shortcut: null, owner_user_id: "u1" } as MessageTemplate;
const DA_EQUIPE = { id: "2", title: "Da equipe", body: "Oi", shortcut: null, owner_user_id: null } as MessageTemplate;
const LISTA = [MEU, DA_EQUIPE];

/** A régua do agent: só o próprio pessoal. */
const soOMeu = (template: MessageTemplate) => template.owner_user_id === "u1";

const empilhar = vi.spyOn(window.history, "pushState");
const trocar = vi.spyOn(window.history, "replaceState");
const voltarUmaPagina = vi.spyOn(window.history, "back").mockImplementation(() => {});

/** `inicial` explícito porque `undefined` é um estado real: a lista ainda não chegou. */
function montar(inicial: { lista: MessageTemplate[] | undefined } = { lista: LISTA }) {
  return renderHook(
    ({ lista }: { lista: MessageTemplate[] | undefined }) =>
      useEditorNaUrl({ templates: lista, podeEditar: soOMeu }),
    { initialProps: inicial },
  );
}

beforeEach(() => {
  busca = "";
  window.history.replaceState(null, "", "/app/templates");
  empilhar.mockClear();
  trocar.mockClear();
  voltarUmaPagina.mockClear();
});
afterEach(() => {
  busca = "";
});

describe("abrir por clique", () => {
  it("editar empilha `?editar=<id>` e sair volta UMA página", () => {
    const { result } = montar();
    expect(result.current.editor).toBeNull();

    act(() => result.current.abrirEdicao(MEU));
    expect(result.current.editor).toEqual({ modo: "editar", template: MEU });
    expect(empilhar).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("?editar=1");

    act(() => result.current.voltar());
    expect(result.current.editor).toBeNull();
    expect(voltarUmaPagina).toHaveBeenCalledTimes(1);
  });

  it("nova empilha `?nova=1`", () => {
    const { result } = montar();
    act(() => result.current.abrirNova());
    expect(result.current.editor).toEqual({ modo: "nova" });
    expect(window.location.search).toBe("?nova=1");
  });

  it("sair duas vezes volta UMA página só (o salvar chama a saída no fim e no `finally`)", () => {
    const { result } = montar();
    act(() => result.current.abrirNova());
    act(() => {
      result.current.voltar();
      result.current.voltar();
    });
    expect(voltarUmaPagina).toHaveBeenCalledTimes(1);
  });

  it("guarda os outros parâmetros da URL", () => {
    window.history.replaceState(null, "", "/app/templates?origem=inbox");
    const { result } = montar();
    act(() => result.current.abrirEdicao(MEU));
    expect(window.location.search).toBe("?origem=inbox&editar=1");
  });
});

describe("chegar por link", () => {
  it("`?editar=<id>` abre aquela resposta; sair limpa a URL sem voltar página", () => {
    busca = "editar=1";
    window.history.replaceState(null, "", "/app/templates?editar=1");
    const { result } = montar();
    expect(result.current.editor).toEqual({ modo: "editar", template: MEU });

    act(() => result.current.voltar());
    expect(result.current.editor).toBeNull();
    expect(voltarUmaPagina).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
    expect(empilhar).not.toHaveBeenCalled();
  });

  it("o link antigo `?modelo=<id>` continua abrindo", () => {
    busca = "modelo=1";
    const { result } = montar();
    expect(result.current.editor).toEqual({ modo: "editar", template: MEU });
  });

  it("espera a lista chegar: sem o dado ainda, não abre nem desiste", () => {
    busca = "editar=1";
    const { result, rerender } = montar({ lista: undefined });
    expect(result.current.editor).toBeNull();
    rerender({ lista: LISTA });
    expect(result.current.editor).toEqual({ modo: "editar", template: MEU });
  });

  it("quem não pode editar a resposta do link fica na biblioteca", () => {
    busca = "editar=2";
    const { result } = montar();
    expect(result.current.editor).toBeNull();
  });

  it("id que não existe na lista não abre nada", () => {
    busca = "editar=nao-existe";
    const { result } = montar();
    expect(result.current.editor).toBeNull();
  });

  it("depois de sair, a lista que recarrega NÃO reabre o editor da mesma URL", () => {
    busca = "modelo=1";
    const { result, rerender } = montar();
    act(() => result.current.voltar());
    // Salvar invalida a lista: chega um array novo, com a URL ainda igual
    // enquanto o roteador não a alcança.
    rerender({ lista: [...LISTA] });
    expect(result.current.editor).toBeNull();
  });

  it("a resposta em edição é a foto da abertura: a lista que recarrega não a troca", () => {
    busca = "editar=1";
    const { result, rerender } = montar();
    rerender({ lista: [{ ...MEU, title: "Meu, já salvo" }, DA_EQUIPE] });
    expect(result.current.editor).toEqual({ modo: "editar", template: MEU });
  });
});

describe("o voltar do navegador", () => {
  it("a URL que volta para a biblioteca fecha o editor", () => {
    const { result, rerender } = montar();
    act(() => result.current.abrirEdicao(MEU));
    // O roteador alcança a URL nova…
    busca = "editar=1";
    rerender({ lista: LISTA });
    expect(result.current.editor).toEqual({ modo: "editar", template: MEU });
    // …e o "voltar" do navegador a devolve.
    busca = "";
    rerender({ lista: LISTA });
    expect(result.current.editor).toBeNull();
    // Sair de novo não volta outra página: a entrada já foi embora.
    act(() => result.current.voltar());
    expect(voltarUmaPagina).not.toHaveBeenCalled();
  });

  it("o avançar do navegador reabre a resposta", () => {
    const { result, rerender } = montar();
    busca = "editar=1";
    rerender({ lista: LISTA });
    expect(result.current.editor).toEqual({ modo: "editar", template: MEU });
  });
});
