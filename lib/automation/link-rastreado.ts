/**
 * NAUTILUS: O LINK RASTREADO DAS AUTOMAÇÕES (Fase 4 do plano do Instagram).
 *
 * O botão "abrir link" não leva direto ao destino: passa por
 * `/api/v1/ir/<token>`, que grava o clique em `cliques_em_links` e redireciona.
 * O token carrega empresa, regra, botão, contato e destino ASSINADOS com o
 * segredo interno: a rota não consulta nada para saber para onde mandar, e
 * ninguém monta um link que redirecione para fora (redirecionamento aberto) ou
 * conte clique em nome de outro contato.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import { env } from "@/lib/env";

const PREFIXO = "nautilus:link-rastreado:v1:";

export interface CargaDoLink {
  /** organização */
  o: string;
  /** regra */
  r: string;
  /** botão */
  b: string;
  /** contato */
  c: string;
  /** destino (https) */
  u: string;
}

function assinatura(corpo: string): Buffer {
  const segredo = env.INTERNAL_SECRET?.trim() ?? "";
  if (segredo.length < 16) throw new Error("INTERNAL_SECRET curto demais para assinar o link rastreado");
  return createHmac("sha256", segredo).update(PREFIXO + corpo, "utf8").digest();
}

export function tokenDoLink(carga: CargaDoLink): string {
  const corpo = Buffer.from(JSON.stringify(carga), "utf8").toString("base64url");
  return `${corpo}.${assinatura(corpo).subarray(0, 16).toString("base64url")}`;
}

export function lerTokenDoLink(token: string): CargaDoLink | null {
  const [corpo, assinado] = token.split(".");
  if (!corpo || !assinado) return null;
  const esperada = assinatura(corpo).subarray(0, 16);
  const recebida = Buffer.from(assinado, "base64url");
  if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
  try {
    const d = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Partial<CargaDoLink>;
    if (![d.o, d.r, d.b, d.c, d.u].every((v) => typeof v === "string" && v.length > 0)) return null;
    if (!/^https:\/\//.test(d.u!)) return null;
    return d as CargaDoLink;
  } catch {
    return null;
  }
}

/** O endereço rastreado que vai no botão. */
export function urlDoLinkRastreado(carga: CargaDoLink): string {
  return `${env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/api/v1/ir/${tokenDoLink(carga)}`;
}
