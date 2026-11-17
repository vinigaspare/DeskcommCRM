"use client";
/**
 * A tela tem largura de computador (o `lg` do Tailwind, 1024px)?
 *
 * Existe para a tela de Campanhas não BUSCAR o que não mostra: no celular a
 * lista e a campanha aberta são telas separadas, e montar as duas escondendo uma
 * com CSS dispararia as consultas da escondida (e o polling da campanha em
 * andamento) à toa. No servidor e na primeira pintura vale `false`: o esqueleto
 * segura o lugar até o navegador responder.
 */
import { useSyncExternalStore } from "react";

const CONSULTA = "(min-width: 1024px)";

/** Navegador sem `matchMedia` (ambiente de teste): vale a tela estreita. */
const temConsulta = (): boolean => typeof window.matchMedia === "function";

function inscrever(avisar: () => void): () => void {
  if (!temConsulta()) return () => {};
  const mq = window.matchMedia(CONSULTA);
  mq.addEventListener("change", avisar);
  return () => mq.removeEventListener("change", avisar);
}

const ler = (): boolean => temConsulta() && window.matchMedia(CONSULTA).matches;
const noServidor = (): boolean => false;

export function useTelaLarga(): boolean {
  return useSyncExternalStore(inscrever, ler, noServidor);
}
