/**
 * NAUTILUS 6.7: os tokens dos dois MCPs (uso e implantação), fora da tela.
 *
 * - Uso: cada pessoa cria o PRÓPRIO, a partir do papel de atendente. Ele é dela
 *   (`user_id`) e só ela o vê e revoga; o admin vê todos em Tokens de API.
 * - Implantação: só admin cria. Vale enquanto quem criou continuar admin.
 *
 * O segredo tem o mesmo formato dos tokens de integração (`dsk_<prefixo>_<…>`),
 * é guardado só como hash e aparece uma vez. Vence em 90 dias.
 */
import { createHash, randomBytes } from "node:crypto";

export const DIAS_DE_VALIDADE = 90;

export const ESCOPOS_DO_MCP = ["mcp:read", "mcp:write"] as const;

export function novoSegredo(): { prefix: string; plaintext: string; hashLiteral: string } {
  const prefix = `dsk_${randomBytes(4).toString("hex")}`;
  const plaintext = `${prefix}_${randomBytes(32).toString("base64url")}`;
  const hash = createHash("sha256").update(plaintext).digest();
  return { prefix, plaintext, hashLiteral: `\\x${hash.toString("hex")}` };
}

export function venceEm(agora: Date = new Date()): string {
  return new Date(agora.getTime() + DIAS_DE_VALIDADE * 86_400_000).toISOString();
}
