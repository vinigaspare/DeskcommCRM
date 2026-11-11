/**
 * O que vai para a string de discagem do Asterisk: o tronco e o número.
 *
 * O Asterisk é compartilhado entre as empresas da instalação, e a string de
 * discagem (`PJSIP/<número>@<endpoint>`) decide por qual tronco a ligação sai.
 * Por isso nenhuma das duas metades vem de valor gravado ou digitado sem régua:
 *
 * - o endpoint é SEMPRE o derivado da organização (`org-<uuid>-trunk-endpoint`),
 *   o nome da seção que a tela de Trunk SIP manda colar no `pjsip.conf`. O valor
 *   de `voip_trunk_settings.endpoint_name` é só exibição; quem disca recalcula;
 * - o número só tem dígitos, com `+` opcional na frente, no tamanho do E.164.
 *   Espaço, hífen, ponto e parênteses que a pessoa digita para ler melhor saem
 *   antes da conferência; qualquer outro caractere recusa o número inteiro.
 */

export function nomeDoEndpoint(organizationId: string): string {
  return `org-${organizationId}-trunk-endpoint`;
}

/** O endereço que o ARI disca para o tronco próprio da organização. */
export function troncoDaOrganizacao(organizationId: string): string {
  return `PJSIP/${nomeDoEndpoint(organizationId)}`;
}

/** Tecnologia e nome de endpoint, sem `@`, sem segunda barra, sem espaço. */
export const FORMATO_DO_TRONCO = /^[A-Za-z][A-Za-z0-9]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** Dígitos com `+` opcional na frente: de 8 (o mínimo que a tela já pedia) a 15 (E.164). */
export const FORMATO_DO_NUMERO = /^\+?[0-9]{8,15}$/;

/** O que a pessoa costuma digitar só para ler melhor o número. */
const SEPARADORES_VISUAIS = /[\s().-]/g;

/**
 * O número pronto para guardar e discar (`+5511999998888` ou `5511999998888`),
 * ou `null` quando sobra qualquer coisa além de dígitos e do `+` inicial.
 */
export function numeroDeDestino(bruto: string): string | null {
  const limpo = bruto.replace(SEPARADORES_VISUAIS, "");
  return FORMATO_DO_NUMERO.test(limpo) ? limpo : null;
}

/**
 * O id do canal que NÓS escolhemos: `voice_calls.asterisk_channel_id`, o
 * `channelId` do originate e o primeiro argumento do `AudioSocket()` do
 * dialplan, que exige UUID. Todo caminho gera `randomUUID()` (minúsculo), e o
 * banco recusa outro formato (CHECK `voice_calls_asterisk_channel_id_formato`,
 * migration 9961): uma vírgula aqui reescreveria os argumentos do AudioSocket.
 */
export const FORMATO_DO_CANAL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * O id NATIVO que o Asterisk dá ao canal que ele mesmo criou (a chamada de
 * entrada): `<epoch>.<sequência>`, ex.: "1789081888.0". Só o ARI o recebe
 * (answer, hangup, variável, continue); nunca vai ao AudioSocket.
 */
export const FORMATO_DO_CANAL_NATIVO = /^[0-9]{1,20}\.[0-9]{1,10}$/;

/** O canal pode ir no caminho de uma rota do ARI? UUID nosso ou id nativo. */
export function canalDoAri(id: string): boolean {
  return FORMATO_DO_CANAL.test(id) || FORMATO_DO_CANAL_NATIVO.test(id);
}
