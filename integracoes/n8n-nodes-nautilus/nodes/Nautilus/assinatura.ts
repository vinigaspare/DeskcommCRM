import { createHmac, timingSafeEqual } from "crypto";

/** A janela do guia de webhooks de saída: requisição com `t` mais velho que isso é recusada. */
export const JANELA_EM_SEGUNDOS = 300;

/**
 * Confere o `X-Webhook-Signature` do CRM: `t=<unix>,v1=<hex>`, em que
 * `v1 = HMAC-SHA256(segredo, "<t>.<X-Webhook-Delivery>.<corpo cru>")`
 * (docs/integracao/webhooks-de-saida.md, seção 3 e vetor de referência).
 */
export function assinaturaConfere(entrada: {
  cabecalho: string;
  entrega: string;
  corpoCru: string;
  segredo: string;
  agoraEmSegundos: number;
}): boolean {
  const partes: Record<string, string> = {};
  for (const par of entrada.cabecalho.split(",")) {
    const [k, ...v] = par.trim().split("=");
    if (k) partes[k] = v.join("=");
  }
  const t = Number(partes.t);
  if (!Number.isInteger(t) || !partes.v1 || !entrada.entrega) return false;
  if (Math.abs(entrada.agoraEmSegundos - t) > JANELA_EM_SEGUNDOS) return false;
  const esperado = createHmac("sha256", entrada.segredo)
    .update(`${partes.t}.${entrada.entrega}.${entrada.corpoCru}`)
    .digest("hex");
  const a = Buffer.from(esperado);
  const b = Buffer.from(partes.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}
