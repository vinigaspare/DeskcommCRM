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

/**
 * O CÓDIGO DO CLIQUE que segue para a página de destino como `mdm` (o nome que
 * as páginas de conteúdo já leem e devolvem no cadastro). Formato
 * `n.<id do clique sem hífens>.<assinatura>`: o prefixo `n.` não casa o formato
 * do Motor de DM (`<número>.<número>`), que ignora o que não é dele.
 */
const PREFIXO_DO_CODIGO = "nautilus:codigo-do-clique:v1:";

function assinaturaDoCodigo(id: string): string {
  const segredo = env.INTERNAL_SECRET?.trim() ?? "";
  if (segredo.length < 16) throw new Error("INTERNAL_SECRET curto demais para assinar o código do clique");
  return createHmac("sha256", segredo).update(PREFIXO_DO_CODIGO + id, "utf8").digest().subarray(0, 9).toString("base64url");
}

export function codigoDoClique(cliqueId: string): string {
  return `n.${cliqueId.replace(/-/g, "")}.${assinaturaDoCodigo(cliqueId)}`;
}

export function lerCodigoDoClique(codigo: unknown): string | null {
  if (typeof codigo !== "string") return null;
  const m = /^n\.([0-9a-f]{32})\.([A-Za-z0-9_-]{12})$/.exec(codigo.trim());
  if (!m) return null;
  const h = m[1]!;
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  const esperada = Buffer.from(assinaturaDoCodigo(id), "utf8");
  const recebida = Buffer.from(m[2]!, "utf8");
  return esperada.length === recebida.length && timingSafeEqual(esperada, recebida) ? id : null;
}

/** O destino com o código do clique em `mdm` (substitui um `mdm` que já exista). */
export function destinoComCodigo(destino: string, codigo: string): string {
  try {
    const u = new URL(destino);
    u.searchParams.set("mdm", codigo);
    return u.toString();
  } catch {
    return destino;
  }
}
