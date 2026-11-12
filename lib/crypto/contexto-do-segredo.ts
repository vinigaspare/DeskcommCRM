/**
 * Onde um segredo cifrado mora: o contexto que `lib/crypto/aes_gcm.ts` põe no
 * dado associado do GCM. Módulo sem dependência nenhuma de propósito: quem lê uma
 * credencial monta o contexto daqui, e um teste que simula a cifra não o apaga.
 */

/** Onde o segredo mora. Cada valor é uma coluna cifrada de uma tabela. */
export type PropositoDoSegredo =
  | "ai_provider_credentials.api_key"
  | "external_db_connections.password"
  | "voip_trunk_settings.password"
  | "voip_trunk_settings.elevenlabs_key"
  | "voice_user_lines.token"
  | "organizations.mcp_externo_chave"
  | "platform_config.valor";

export interface ContextoDoSegredo {
  proposito: PropositoDoSegredo;
  /** `null` só para segredo da instalação, que não é de organização nenhuma. */
  organizacao: string | null;
  /** A chave da linha: o `id`, ou o que a tabela usa como chave única. */
  linha: string;
}

/** A chave de IA de uma organização, na linha `id` de `ai_provider_credentials`. */
export function contextoDaCredencialDeIa(organizacao: string, id: string): ContextoDoSegredo {
  return { proposito: "ai_provider_credentials.api_key", organizacao, linha: id };
}
