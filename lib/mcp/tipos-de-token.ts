/**
 * Os três tipos de token de `api_tokens.tipo` (CHECK `api_tokens_tipo_conhecido`,
 * migration 9924, Nautilus 6.7).
 *
 * - `integracao`: o token de servidor de sempre, preso à empresa, com as
 *   permissões marcadas por quem criou. Único aceito pela API REST.
 * - `uso`: o MCP de quem usa. Preso a uma PESSOA (`user_id`): cada chamada
 *   relê o papel dela na empresa e roda com a permissão dela no banco.
 * - `implantacao`: o MCP de quem implanta. Só um admin cria; alcança só as
 *   ferramentas de montar a empresa.
 */
export const TIPOS_DE_TOKEN = ["integracao", "uso", "implantacao"] as const;
export type TipoDeToken = (typeof TIPOS_DE_TOKEN)[number];
