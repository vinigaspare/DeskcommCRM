/**
 * O que as rotas de webhook da Nuvemshop guardam e o que elas aceitam.
 *
 * Dois cuidados que valem para as quatro rotas
 * (`app/api/v1/webhooks/nuvemshop/{[event],customer-redact,customer-data-request,store-redact}`):
 *
 * 1. O arquivo de eventos (`webhook_events_log`) NÃO guarda o cabeçalho de
 *    assinatura. A assinatura cobre só os bytes do corpo, sem carimbo de tempo
 *    nem tipo de evento, e a chave é o segredo do app, que não expira. Corpo e
 *    assinatura guardados lado a lado formam um par que continua valendo para
 *    sempre, em qualquer rota da Nuvemshop. Ninguém relê esse cabeçalho: a
 *    assinatura é conferida na chegada e o resultado fica em `valid_signature`.
 *
 * 2. A rota de apagar a loja confere que o corpo assinado É um pedido de apagar
 *    a loja. A assinatura prova que a Nuvemshop mandou aqueles bytes, e não que
 *    os mandou para esta rota.
 */

/** Cabeçalho em que a Nuvemshop manda a assinatura HMAC do corpo. */
export const CABECALHO_DE_ASSINATURA_NUVEMSHOP = "x-linkedstore-hmac-sha256";

/** Cabeçalhos que nunca entram no arquivo de eventos. */
const FORA_DO_ARQUIVO = new Set(["authorization", "cookie", CABECALHO_DE_ASSINATURA_NUVEMSHOP]);

/** Os cabeçalhos do pedido, sem credencial e sem a assinatura do corpo. */
export function cabecalhosParaOArquivo(headers: Headers): Record<string, string> {
  const guardados: Record<string, string> = {};
  headers.forEach((value, key) => {
    const k = key.toLowerCase();
    if (k.startsWith("authorization") || FORA_DO_ARQUIVO.has(k)) return;
    guardados[key] = value;
  });
  return guardados;
}

/** O nome do evento de apagar a loja, como a Nuvemshop o escreve. */
export const EVENTO_APAGAR_LOJA = "store/redact";

/**
 * Campos que só existem no corpo de OUTRO evento da Nuvemshop: o `id` do
 * recurso dos webhooks de pedido, produto e cliente, e os campos dos pedidos de
 * titular (apagar um cliente, pedir os dados de um cliente).
 */
const CAMPOS_DE_OUTRO_EVENTO = [
  "id",
  "customer",
  "orders_to_redact",
  "orders_requested",
  "checkouts_requested",
  "drafts_orders_requested",
  "data_request",
] as const;

/**
 * O corpo é um pedido de apagar a loja? O pedido da Nuvemshop traz o
 * `store_id` e nada que identifique um recurso. Quando o corpo declara o
 * evento, ele tem de ser `store/redact`.
 */
export function ehPedidoDeApagarALoja(body: unknown): boolean {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return false;
  const corpo = body as Record<string, unknown>;
  const loja = corpo["store_id"];
  if (!(typeof loja === "number" || (typeof loja === "string" && loja.trim() !== ""))) return false;
  if ("event" in corpo && corpo["event"] !== EVENTO_APAGAR_LOJA) return false;
  return !CAMPOS_DE_OUTRO_EVENTO.some((campo) => campo in corpo);
}
