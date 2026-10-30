/**
 * NAUTILUS: O HTTP DO CHAT DO SITE — CORS e limite de pedidos.
 *
 * O widget roda no site DA EMPRESA, outro domínio: sem CORS o navegador do
 * visitante não deixa o script ler a resposta. A permissão é ampla de propósito
 * (`*`): a chave do canal já é pública, e o que protege a conversa é o segredo
 * do navegador, que vai num cabeçalho e nunca em cookie.
 */
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { ipDoCliente } from "@/lib/http/ip-do-cliente";

export const CABECALHO_DO_VISITANTE = "x-visitante";

export const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": `content-type, ${CABECALHO_DO_VISITANTE}`,
  "Access-Control-Max-Age": "86400",
};

export function respostaJson(corpo: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS, ...extra },
  });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

/** `true` quando passou do limite. Conta por chave do canal E por IP. */
export async function passouDoLimite(chave: string, headers: Headers, acao: string, limitePorMinuto: number): Promise<boolean> {
  const ip = ipDoCliente(headers) ?? "sem-ip";
  const r = await checkRateLimit(`site:${acao}:${chave}:${ip}`, limitePorMinuto, 60);
  return !r.allowed;
}
