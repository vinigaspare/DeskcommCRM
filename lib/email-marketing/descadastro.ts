/**
 * NAUTILUS: O DESCADASTRO DA CAMPANHA DE E-MAIL — o link assinado e a lista de quem saiu.
 *
 * Todo e-mail de campanha leva um link para a pessoa sair da lista daquela
 * empresa, e o cabeçalho `List-Unsubscribe` (com o clique único do Gmail e do
 * Yahoo, RFC 8058). O link carrega a empresa, o e-mail e a campanha, assinados
 * com o `INTERNAL_SECRET` (com prefixo próprio, para a assinatura não servir em
 * outro lugar). Quem tem o link descadastra aquele e-mail daquela empresa e nada
 * mais: não dá para descadastrar outro endereço nem ler dado nenhum.
 *
 * A lista (`email_descadastros`) guarda um hash do e-mail, não o endereço. O hash
 * atual é HMAC-SHA256 com uma chave derivada da chave da instalação, sobre
 * `organização|e-mail`, com o prefixo `h1:`: sem a chave, que mora no servidor, um
 * e-mail conhecido não se confere contra a lista, e o mesmo e-mail dá hashes
 * diferentes em duas empresas. O formato antigo (SHA-256 puro) continua sendo lido,
 * e o worker o regrava quando um contato da empresa tem o e-mail da linha
 * (`regravar-hashes-legados.ts`).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { chaveDerivada } from "@/lib/crypto/aes_gcm";

const PREFIXO = "nautilus:email-descadastro:v1:";

export const MOTIVOS_DE_DESCADASTRO = ["descadastro", "devolucao", "reclamacao", "manual"] as const;
export type MotivoDeDescadastro = (typeof MOTIVOS_DE_DESCADASTRO)[number];

/** Minúsculas e sem espaço: o mesmo e-mail escrito de dois jeitos é UM endereço. */
export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Formato mínimo de endereço que vale tentar entregar. */
export function emailValido(email: string): boolean {
  const e = normalizarEmail(email);
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
}

/** O que distingue o hash com chave do antigo, que é só hex. */
export const PREFIXO_DO_HASH_DO_EMAIL = "h1:";

const PROPOSITO_DA_CHAVE = "email_descadastros.email_hash";

/** O hash do e-mail, no formato que se grava. */
export function hashDoEmail(organizationId: string, email: string): string {
  return (
    PREFIXO_DO_HASH_DO_EMAIL +
    createHmac("sha256", chaveDerivada(PROPOSITO_DA_CHAVE))
      .update(`${organizationId}|${normalizarEmail(email)}`, "utf8")
      .digest("hex")
  );
}

/** O hash antigo, SHA-256 puro. Só para encontrar a linha gravada antes; nunca se grava. */
export function hashLegadoDoEmail(email: string): string {
  return createHash("sha256").update(normalizarEmail(email), "utf8").digest("hex");
}

/** Os dois hashes que podem estar gravados para este e-mail: o atual e o antigo. */
export function hashesPossiveisDoEmail(organizationId: string, email: string): [string, string] {
  return [hashDoEmail(organizationId, email), hashLegadoDoEmail(email)];
}

/**
 * Para a classificação da audiência, que pergunta `suprimidos.has(hash(email))`:
 * devolve o hash que está na lista, seja o atual ou o antigo, e o atual quando
 * nenhum está.
 */
export function hashDoEmailParaConsultar(
  organizationId: string,
  suprimidos: ReadonlySet<string>,
): (email: string) => string {
  return (email) => {
    const atual = hashDoEmail(organizationId, email);
    if (suprimidos.has(atual)) return atual;
    const legado = hashLegadoDoEmail(email);
    return suprimidos.has(legado) ? legado : atual;
  };
}

/** "m…@gmail.com": a tela reconhece a linha sem mostrar o endereço. */
export function mascararEmail(email: string): string {
  const e = normalizarEmail(email);
  const arroba = e.indexOf("@");
  if (arroba <= 0) return "…";
  return `${e[0]}…${e.slice(arroba)}`;
}

export interface CargaDoDescadastro {
  organizationId: string;
  email: string;
  campaignId: string | null;
}

function segredoConferido(segredo: string): string {
  const s = segredo?.trim() ?? "";
  if (s.length < 16) throw new Error("segredo curto demais para assinar o link de descadastro");
  return s;
}

function assinatura(carga: string, segredo: string): Buffer {
  return createHmac("sha256", segredoConferido(segredo)).update(PREFIXO + carga, "utf8").digest();
}

/** O token do link: carga em base64url, ponto, assinatura em base64url. */
export function tokenDeDescadastro(carga: CargaDoDescadastro, segredo: string): string {
  const texto = JSON.stringify({ o: carga.organizationId, e: normalizarEmail(carga.email), c: carga.campaignId });
  const corpo = Buffer.from(texto, "utf8").toString("base64url");
  return `${corpo}.${assinatura(corpo, segredo).toString("base64url")}`;
}

/** Lê o token; `null` quando a assinatura não confere ou o conteúdo não tem a forma certa. */
export function lerTokenDeDescadastro(token: string, segredo: string): CargaDoDescadastro | null {
  if (typeof token !== "string" || token.length > 2000) return null;
  const [corpo, assinado, sobra] = token.split(".");
  if (!corpo || !assinado || sobra !== undefined) return null;
  const esperado = assinatura(corpo, segredo);
  const recebido = Buffer.from(assinado, "base64url");
  if (recebido.length !== esperado.length || !timingSafeEqual(recebido, esperado)) return null;
  try {
    const dados = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Record<string, unknown>;
    const uuid = /^[0-9a-f-]{36}$/i;
    if (typeof dados.o !== "string" || !uuid.test(dados.o)) return null;
    if (typeof dados.e !== "string" || !emailValido(dados.e)) return null;
    if (dados.c !== null && (typeof dados.c !== "string" || !uuid.test(dados.c))) return null;
    return { organizationId: dados.o, email: dados.e, campaignId: (dados.c as string | null) ?? null };
  } catch {
    return null;
  }
}
