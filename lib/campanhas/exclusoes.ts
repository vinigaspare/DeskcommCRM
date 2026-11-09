/**
 * A lista de exclusão da OPERAÇÃO — "não mande campanha para este número".
 *
 * ═══ Por que não é opt-out ═══
 *
 * Opt-out é do TITULAR: ele pediu para parar, e `contacts.is_blocked` responde
 * por isso no produto inteiro — o agente também para. A exclusão aqui é uma
 * decisão de quem opera ("este número é do contador", "este é um concorrente",
 * "este cliente a gente fala por telefone"), e ela não pode virar bloqueio
 * geral: se a pessoa escrever, o atendimento responde normalmente.
 *
 * Por isso são duas listas, e não uma com um campo a mais. Juntá-las faria a
 * decisão operacional silenciar o atendimento — o oposto do que quem excluiu
 * quis dizer.
 *
 * ═══ Por que hash ═══
 *
 * Dedup e consulta funcionam igual com hash, e uma lista de "não mandar" não
 * precisa ser mais um lugar onde telefone de gente mora. O que fica legível são
 * os últimos dígitos, o suficiente para a pessoa reconhecer o que ela mesma
 * cadastrou.
 *
 * ═══ Por que HMAC com a organização ═══
 *
 * Telefone tem de 8 a 15 dígitos: o SHA-256 puro de um número se desfaz numa
 * busca local, e a linha de um contato anonimizado guarda só o hash (o veto
 * precisa continuar valendo). O hash atual é HMAC-SHA256 com uma chave derivada
 * da chave da instalação, sobre `organização|telefone`: sem a chave, que mora no
 * servidor e não no banco, ninguém volta ao número, e o mesmo número dá hashes
 * diferentes em duas empresas.
 *
 * O formato antigo (SHA-256 puro, sem prefixo) continua sendo lido, porque não há
 * como recalculá-lo sem o número. O worker o regrava quando o telefone do contato
 * da linha confere (`regravar-hashes-legados.ts`); a linha sem número (cadastrada
 * à mão sem contato, ou de contato já anonimizado) fica no formato antigo.
 */
import { createHash, createHmac } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { chaveDerivada } from "@/lib/crypto/aes_gcm";

/** O que distingue o hash com chave do antigo, que é só hex. */
export const PREFIXO_DO_HASH = "h1:";

const PROPOSITO_DA_CHAVE = "campaign_suppressions.recipient_address_hash";

/**
 * O hash do endereço, no formato que se grava. Normaliza antes: o que entra pela
 * tela pode vir com espaço, traço e parêntese, e `+55 (48) 99999-0000` tem de
 * casar com `+5548999990000`, senão a exclusão existe e não pega.
 *
 * O mesmo cálculo está documentado no comentário da coluna (migration 9943):
 * mudar um lado sem o outro faz a lista parar de casar, em silêncio.
 */
export function hashDoEndereco(organizationId: string, bruto: string): string {
  const normalizado = normalizarEndereco(bruto);
  return (
    PREFIXO_DO_HASH +
    createHmac("sha256", chaveDerivada(PROPOSITO_DA_CHAVE))
      .update(`${organizationId}|${normalizado}`, "utf8")
      .digest("hex")
  );
}

/** O hash antigo, SHA-256 puro. Só para encontrar a linha gravada antes; nunca se grava. */
export function hashLegadoDoEndereco(bruto: string): string {
  return createHash("sha256").update(normalizarEndereco(bruto), "utf8").digest("hex");
}

export function ehHashLegado(hash: string): boolean {
  return !hash.startsWith(PREFIXO_DO_HASH);
}

/** Os dois hashes que podem estar gravados para este endereço: o atual e o antigo. */
export function hashesPossiveisDoEndereco(organizationId: string, bruto: string): [string, string] {
  return [hashDoEndereco(organizationId, bruto), hashLegadoDoEndereco(bruto)];
}

/**
 * Para a classificação da audiência, que pergunta `suprimidos.has(hash(endereco))`:
 * devolve o hash que está na lista, seja ele o atual ou o antigo, e o atual quando
 * nenhum está.
 */
export function hashParaConsultar(
  organizationId: string,
  suprimidos: ReadonlySet<string>,
): (endereco: string) => string {
  return (endereco) => {
    const atual = hashDoEndereco(organizationId, endereco);
    if (suprimidos.has(atual)) return atual;
    const legado = hashLegadoDoEndereco(endereco);
    return suprimidos.has(legado) ? legado : atual;
  };
}

/** Só dígitos, com o `+` na frente — a mesma forma de `contacts.phone_number`. */
export function normalizarEndereco(bruto: string): string {
  const digitos = (bruto ?? "").replace(/\D/g, "");
  return digitos === "" ? "" : `+${digitos}`;
}

/** Os últimos dígitos, para a tela. Nunca o número inteiro. */
export function finalDoEndereco(bruto: string): string {
  const n = normalizarEndereco(bruto);
  return n.length <= 4 ? n : n.slice(-4);
}

/** Um endereço só vira exclusão se for telefone de verdade. */
export function enderecoValido(bruto: string): boolean {
  return /^\+\d{8,15}$/.test(normalizarEndereco(bruto));
}

/**
 * Os hashes excluídos da organização.
 *
 * Devolve `Set` porque quem chama é a classificação da audiência, que pergunta
 * uma vez por lista e consulta por contato — e uma consulta por contato numa
 * lista de 500 seriam 500 idas ao banco.
 */
export async function hashesExcluidos(
  admin: SupabaseClient,
  organizationId: string,
): Promise<Set<string>> {
  const { data, error } = await admin
    .from("campaign_suppressions")
    .select("recipient_address_hash")
    .eq("organization_id", organizationId);
  if (error) throw new Error(`exclusões: leitura — ${error.message}`);
  return new Set(
    (data ?? []).map((l) => (l as { recipient_address_hash: string }).recipient_address_hash),
  );
}
