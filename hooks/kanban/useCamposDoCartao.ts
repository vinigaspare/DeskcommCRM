"use client";

import { useCallback, useSyncExternalStore } from "react";

import {
  CAMPOS_PADRAO,
  chaveDosCampos,
  lerEscolha,
  type CampoDoCartao,
  type EscolhaDosCampos,
} from "@/lib/kanban/campos-do-cartao";

/**
 * A escolha dos "Campos do cartão" de um funil, compartilhada entre o painel e
 * todos os cartões do quadro.
 *
 * Um cache por chave neste módulo: com 130 cartões na tela, cada um lendo o
 * `localStorage` e fazendo `JSON.parse` a cada render seria trabalho jogado fora.
 * O painel grava, avisa os ouvintes e todo cartão redesenha junto.
 *
 * O armazenamento pode faltar (janela anônima, dado do site bloqueado): toda
 * leitura e escrita tem try/catch, e sem ele a escolha vale só nesta aba.
 */
const cache = new Map<string, EscolhaDosCampos>();
const ouvintes = new Set<() => void>();

function ler(chave: string): EscolhaDosCampos {
  const guardada = cache.get(chave);
  if (guardada) return guardada;
  let bruto: string | null = null;
  try {
    bruto = window.localStorage.getItem(chave);
  } catch {
    bruto = null;
  }
  const escolha = lerEscolha(bruto);
  cache.set(chave, escolha);
  return escolha;
}

function gravar(chave: string, escolha: EscolhaDosCampos): void {
  cache.set(chave, escolha);
  try {
    window.localStorage.setItem(chave, JSON.stringify(escolha));
  } catch {
    /* sem armazenamento: vale só nesta aba */
  }
  for (const avisar of ouvintes) avisar();
}

function assinar(avisar: () => void): () => void {
  ouvintes.add(avisar);
  return () => ouvintes.delete(avisar);
}

export function useCamposDoCartao(pipelineId: string) {
  const chave = chaveDosCampos(pipelineId);
  const escolha = useSyncExternalStore(
    assinar,
    () => ler(chave),
    () => CAMPOS_PADRAO,
  );
  const alternar = useCallback(
    (campo: CampoDoCartao, ligado: boolean) => gravar(chave, { ...ler(chave), [campo]: ligado }),
    [chave],
  );
  const restaurar = useCallback(() => gravar(chave, { ...CAMPOS_PADRAO }), [chave]);
  return { escolha, alternar, restaurar };
}
