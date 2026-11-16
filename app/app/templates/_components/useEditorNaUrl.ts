"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";

import type { MessageTemplate } from "@/hooks/inbox/useMessageTemplates";

/** O que ocupa a tela no lugar da biblioteca. `null` é a biblioteca. */
export type EditorAberto = { modo: "nova" } | { modo: "editar"; template: MessageTemplate } | null;

/** Os parâmetros que este hook escreve e limpa. `modelo` é o link antigo. */
const PARAMETROS = ["editar", "modelo", "nova"] as const;

/** A URL de agora, sem os parâmetros do editor e, se vier um, com ele. */
function urlCom(parametro?: { nome: (typeof PARAMETROS)[number]; valor: string }): string {
  const parametros = new URLSearchParams(window.location.search);
  for (const nome of PARAMETROS) parametros.delete(nome);
  if (parametro) parametros.set(parametro.nome, parametro.valor);
  const query = parametros.toString();
  return query ? `${window.location.pathname}?${query}` : window.location.pathname;
}

/**
 * O EDITOR EM TELA PRÓPRIA, SEM ROTA NOVA (base E, Etapa 3).
 *
 * O editor ocupa a tela no lugar da biblioteca, e o que diz qual dos dois está
 * aberto mora na URL da MESMA página: `?nova=1` e `?editar=<id>`. Assim o
 * "voltar" do navegador sai do editor, e o link de uma resposta abre nela.
 *
 * ─── History API, e não `router.push` ──────────────────────────────────────
 *
 * Pela razão medida na Inbox (#1629) e repetida na Agenda: `window.history`
 * troca a query SEM pedir um novo Server Component, e `page.tsx` desta rota é
 * `force-dynamic` (autentica e resolve a empresa a cada pedido). Com
 * `router.push`, abrir um cartão esperaria uma ida ao servidor. O App Router
 * acompanha `pushState`/`replaceState`: `useSearchParams` muda junto, e o
 * "voltar" do navegador também chega por ele.
 *
 * ─── Estado local, com a URL por cima ──────────────────────────────────────
 *
 * Quem a tela renderiza é o estado local; a URL o ALCANÇA quando muda (voltar e
 * avançar do navegador, link colado). O clique não espera a URL: troca o estado
 * e escreve o histórico no mesmo gesto.
 *
 * A resposta em edição é uma FOTO tirada na abertura, e não a linha viva da
 * lista: salvar invalida a lista no meio do envio (o PATCH antes dos uploads),
 * e trocar a resposta debaixo do formulário apagaria o que ele ainda não subiu.
 *
 * ─── `?modelo=<id>` continua valendo ───────────────────────────────────────
 *
 * É o link direto que a integração devolve ("use o modelo X"). Ele abre a
 * edição só para quem pode editar: a mesma régua da lista (`podeEditar`). Um
 * agent com o link de uma resposta da equipe fica na biblioteca, onde ela está
 * visível; abrir o formulário ali seria um Salvar que a RLS recusa.
 */
export function useEditorNaUrl({
  templates,
  podeEditar,
}: {
  templates: MessageTemplate[] | undefined;
  podeEditar: (template: MessageTemplate) => boolean;
}) {
  // `?.` porque o hook devolve null fora de um contexto de navegação (o que
  // acontece em teste e em render estático), como no resto do repo.
  const busca = useSearchParams();
  const nova = busca?.get("nova") === "1";
  const idNaUrl = busca?.get("editar") ?? busca?.get("modelo") ?? null;
  const chave = nova ? "nova" : idNaUrl ? `editar:${idNaUrl}` : "";

  const [editor, setEditor] = React.useState<EditorAberto>(nova ? { modo: "nova" } : null);
  /** A última URL que o efeito abaixo já resolveu: cada URL abre UMA vez. */
  const resolvida = React.useRef<string | null>(null);
  /** O editor está aberto. É o que deixa `voltar` ser chamado duas vezes sem dano. */
  const aberto = React.useRef(nova);
  /** A entrada do editor no histórico foi posta por um clique daqui. */
  const empilhou = React.useRef(false);

  React.useEffect(() => {
    if (resolvida.current === chave) return;
    if (chave === "") {
      // A URL voltou para a biblioteca (o "voltar" do navegador).
      resolvida.current = chave;
      aberto.current = false;
      empilhou.current = false;
      setEditor(null);
      return;
    }
    if (chave === "nova") {
      resolvida.current = chave;
      aberto.current = true;
      setEditor((atual) => (atual?.modo === "nova" ? atual : { modo: "nova" }));
      return;
    }
    // A lista chega depois: enquanto ela não tem a resposta pedida, NÃO marca
    // como resolvida. Marcar aqui faria o link depender de o dado já estar em
    // cache.
    const alvo = templates?.find((template) => template.id === idNaUrl);
    if (!alvo) return;
    resolvida.current = chave;
    if (!podeEditar(alvo)) {
      aberto.current = false;
      setEditor(null);
      return;
    }
    aberto.current = true;
    setEditor((atual) =>
      atual?.modo === "editar" && atual.template.id === alvo.id ? atual : { modo: "editar", template: alvo },
    );
  }, [chave, idNaUrl, templates, podeEditar]);

  /** Abre o editor e põe UMA entrada no histórico (trocar de editor não empilha outra). */
  const abrir = React.useCallback((proximo: Exclude<EditorAberto, null>) => {
    const url =
      proximo.modo === "nova"
        ? urlCom({ nome: "nova", valor: "1" })
        : urlCom({ nome: "editar", valor: proximo.template.id });
    if (aberto.current) window.history.replaceState(null, "", url);
    else {
      window.history.pushState(null, "", url);
      empilhou.current = true;
    }
    aberto.current = true;
    setEditor(proximo);
  }, []);

  const abrirNova = React.useCallback(() => abrir({ modo: "nova" }), [abrir]);
  const abrirEdicao = React.useCallback(
    (template: MessageTemplate) => abrir({ modo: "editar", template }),
    [abrir],
  );

  /**
   * Volta para a biblioteca. Quem abriu o editor por um clique daqui volta UMA
   * página no histórico (o mesmo que o "voltar" do navegador faria); quem chegou
   * por link direto não tem para onde voltar, e a URL só perde o parâmetro.
   */
  const voltar = React.useCallback(() => {
    if (!aberto.current) return;
    aberto.current = false;
    setEditor(null);
    if (empilhou.current) {
      empilhou.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", urlCom());
    }
  }, []);

  return { editor, abrirNova, abrirEdicao, voltar };
}
