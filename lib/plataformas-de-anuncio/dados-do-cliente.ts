/**
 * Normalização dos dados da pessoa ANTES do hash (Nautilus 5.5), a mesma para
 * Meta e TikTok: as duas casam o SHA-256 do valor normalizado, e um espaço ou
 * maiúscula a mais vira outro hash, que não casa com ninguém.
 *
 * Regras das plataformas: e-mail em minúsculas e sem espaço; nome em
 * minúsculas, sem acento nem pontuação; cidade junta, sem espaço; estado com
 * as duas letras; CEP só com dígitos; país em duas letras minúsculas.
 * Valor que não sobrevive à normalização (e-mail sem @, estado com nome
 * inteiro) não vai: dado errado em hash só piora o casamento.
 */
import { createHash } from "node:crypto";

import type { ConversaoOffline } from "./types";

export const sha256 = (valor: string): string => createHash("sha256").update(valor).digest("hex");

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");

export function normalizarEmail(email: string | null): string | null {
  const e = (email ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** Primeiro e último nome, em minúsculas e só letras. "Maria da Silva" → maria / silva. */
export function normalizarNome(nome: string | null): { primeiro: string; ultimo: string | null } | null {
  const partes = semAcento(nome ?? "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (partes.length === 0) return null;
  return { primeiro: partes[0]!, ultimo: partes.length > 1 ? partes[partes.length - 1]! : null };
}

export function normalizarCidade(cidade: string | null): string | null {
  const c = semAcento(cidade ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return c || null;
}

export function normalizarEstado(estado: string | null): string | null {
  const e = semAcento(estado ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return e.length === 2 ? e : null;
}

export function normalizarCep(cep: string | null): string | null {
  const c = (cep ?? "").replace(/\D/g, "");
  return c.length >= 5 ? c : null;
}

/** O país pelo DDI do telefone. Só o Brasil é reconhecido; o resto fica sem país. */
export function paisDoTelefone(telefone: string | null): string | null {
  return telefone && telefone.startsWith("55") && telefone.length >= 12 ? "br" : null;
}

export interface DadosEmHash {
  em?: string;
  fn?: string;
  ln?: string;
  ct?: string;
  st?: string;
  zp?: string;
  country?: string;
  external_id?: string;
  client_ip_address?: string;
  client_user_agent?: string;
}

/**
 * Os campos de cliente no formato das duas plataformas: tudo em hash, menos IP
 * e navegador, que as plataformas pedem em claro (são do navegador, não da
 * ficha).
 */
export function dadosEmHash(conversao: Pick<ConversaoOffline, "cliente" | "telefone">): DadosEmHash {
  const c = conversao.cliente;
  if (!c) return {};
  const saida: DadosEmHash = {};
  const email = normalizarEmail(c.email);
  if (email) saida.em = sha256(email);
  const nome = normalizarNome(c.nome);
  if (nome) {
    saida.fn = sha256(nome.primeiro);
    if (nome.ultimo) saida.ln = sha256(nome.ultimo);
  }
  const cidade = normalizarCidade(c.cidade);
  if (cidade) saida.ct = sha256(cidade);
  const estado = normalizarEstado(c.estado);
  if (estado) saida.st = sha256(estado);
  const cep = normalizarCep(c.cep);
  if (cep) saida.zp = sha256(cep);
  const pais = paisDoTelefone(conversao.telefone);
  if (pais) saida.country = sha256(pais);
  saida.external_id = sha256(c.idExterno);
  if (c.ip) saida.client_ip_address = c.ip;
  if (c.navegador) saida.client_user_agent = c.navegador;
  return saida;
}
