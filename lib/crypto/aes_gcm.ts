/**
 * AES-256-GCM helpers para `ai_provider_credentials`.
 *
 * Key source: `process.env.AI_CRED_AES_KEY` — 32 bytes em base64.
 * Output do `encryptKey`: três `Buffer`s separados (ciphertext, IV de 12 bytes,
 * tag de 16 bytes) que são gravados como `bytea` na tabela. Pra uso via PostgREST
 * use o helper `bufToBytea()` que produz a literal `\x<hex>`.
 *
 * Plaintext NUNCA deve ser logado, persistido ou retornado em response — apenas
 * o `last4` é exposto via view `ai_provider_credentials_safe`.
 *
 * Todo segredo cifrado aqui é amarrado à linha onde mora (auditoria de 04/11/2026):
 * o `ContextoDoSegredo` vira dado associado do GCM, e o texto cifrado só abre na
 * mesma tabela, coluna, organização e linha. Sem isso, a chave da instalação é uma
 * só, e quem consegue mover bytes no banco (a chave de serviço basta) leva a senha
 * do banco externo para a própria credencial de IA e pede para o servidor usá-la.
 *
 * O formato amarrado usa IV de 16 bytes; o antigo, sem dado associado, tem 12. O
 * antigo ainda abre, para quem atualiza não perder o que já guardou, e
 * `recifrar-legados.ts` o converte na primeira passada do worker.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { env } from "@/lib/env";

import type { ContextoDoSegredo } from "./contexto-do-segredo";

export type { ContextoDoSegredo, PropositoDoSegredo } from "./contexto-do-segredo";

const KEY_LENGTH_BYTES = 32;
/** IV do formato antigo, sem dado associado. Só abre, nunca é gravado. */
const IV_LEGADO_BYTES = 12;
/** IV do formato amarrado à linha. O tamanho é o que distingue os dois formatos. */
const IV_LENGTH_BYTES = 16;
const TAG_LENGTH_BYTES = 16;

let cachedKey: Buffer | null = null;

function getKey(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = env.AI_CRED_AES_KEY;
  if (!raw) {
    throw new Error(
      "AI_CRED_AES_KEY não configurada. Defina em .env.local (32 bytes base64).",
    );
  }
  let buf: Buffer;
  try {
    buf = Buffer.from(raw, "base64");
  } catch {
    throw new Error("AI_CRED_AES_KEY inválida: base64 malformado.");
  }
  if (buf.length !== KEY_LENGTH_BYTES) {
    throw new Error(
      `AI_CRED_AES_KEY deve ter exatamente 32 bytes (lido: ${buf.length}). Gere com: openssl rand -base64 32`,
    );
  }
  cachedKey = buf;
  return buf;
}

function dadoAssociado(c: ContextoDoSegredo): Buffer {
  if (!c.linha) throw new Error("contexto do segredo sem linha");
  return Buffer.from(`segredo/v2|${c.proposito}|${c.organizacao ?? "-"}|${c.linha}`, "utf8");
}

const chavesDerivadas = new Map<string, Buffer>();

/**
 * Uma chave própria de um propósito, derivada da chave da instalação (HKDF-SHA256).
 * Não cifra nada: serve a HMAC, como o hash da lista de exclusão das campanhas. A
 * chave da instalação nunca sai daqui, e trocar o propósito dá outra chave.
 */
export function chaveDerivada(proposito: string): Buffer {
  const pronta = chavesDerivadas.get(proposito);
  if (pronta) return pronta;
  const chave = Buffer.from(
    hkdfSync("sha256", getKey(), Buffer.from("deskcomm/chave-derivada/v1", "utf8"), Buffer.from(proposito, "utf8"), 32),
  );
  chavesDerivadas.set(proposito, chave);
  return chave;
}

/** O texto cifrado ainda está no formato antigo, sem amarra à linha. */
export function ehCifraLegada(iv: Buffer): boolean {
  return iv.length === IV_LEGADO_BYTES;
}

export interface EncryptedSecret {
  ciphertext: Buffer;
  iv: Buffer;
  tag: Buffer;
  /** Últimos 4 chars do plaintext, mostrados na UI pra identificação. */
  last4: string;
}

export function encryptKey(plaintext: string, contexto: ContextoDoSegredo): EncryptedSecret {
  if (!plaintext || typeof plaintext !== "string") {
    throw new Error("plaintext inválido pra encryptKey()");
  }
  const aad = dadoAssociado(contexto);
  const key = getKey();
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  if (tag.length !== TAG_LENGTH_BYTES) {
    throw new Error(`tag length inesperada: ${tag.length}`);
  }
  const last4 = plaintext.slice(-4);
  return { ciphertext, iv, tag, last4 };
}

export function decryptKey(
  input: {
    ciphertext: Buffer;
    iv: Buffer;
    tag: Buffer;
  },
  contexto: ContextoDoSegredo,
): string {
  const { ciphertext, iv, tag } = input;
  const aad = dadoAssociado(contexto);
  if (iv.length !== IV_LENGTH_BYTES && iv.length !== IV_LEGADO_BYTES) {
    throw new Error(`iv com tamanho inesperado: ${iv.length}`);
  }
  const key = getKey();
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  // O formato antigo não tem dado associado; o novo só abre com o da mesma linha.
  if (iv.length === IV_LENGTH_BYTES) decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString("utf8");
}

/**
 * Converte um Buffer em literal hex aceito pelo PostgREST pra colunas `bytea`.
 */
export function bufToBytea(buf: Buffer): string {
  return `\\x${buf.toString("hex")}`;
}

/**
 * Inverso de `bufToBytea`: aceita o que o PostgREST devolve em colunas bytea
 * (string `\xHEX` em modo padrão, ou Buffer/Uint8Array dependendo do driver).
 */
export function byteaToBuffer(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === "string") {
    const hex = value.startsWith("\\x") ? value.slice(2) : value;
    return Buffer.from(hex, "hex");
  }
  throw new Error("byteaToBuffer: formato inesperado");
}
