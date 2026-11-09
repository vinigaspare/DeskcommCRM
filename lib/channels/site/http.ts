/**
 * NAUTILUS: O HTTP DO CHAT DO SITE — CORS e limite de pedidos.
 *
 * O widget roda no site DA EMPRESA, outro domínio: sem CORS o navegador do
 * visitante não deixa o script ler a resposta. A permissão é ampla de propósito
 * (`*`): a chave do canal já é pública, e o que protege a conversa é o segredo
 * do navegador, que vai num cabeçalho e nunca em cookie.
 */
import { isIP } from "node:net";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { ipDoCliente } from "@/lib/http/ip-do-cliente";
import { logger } from "@/lib/logger";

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

/**
 * Teto do CANAL inteiro por minuto, somando todos os visitantes, nas ações que
 * criam coisa no CRM (contato, negócio, turno da IA). O teto por IP sozinho
 * não segura quem troca de endereço a cada pedido: cada IP novo traria cota
 * nova. Ler e buscar a configuração não criam nada e ficam só com o por IP,
 * porque todo widget aberto lê em intervalos e um teto agregado ali calaria
 * site movimentado sem proteger nada.
 */
export const TETO_DO_CANAL_POR_MINUTO: Readonly<Record<string, number>> = {
  conversa: 60,
  escrever: 300,
};

/**
 * `true` quando passou do limite. Conta por chave do canal E IP e, nas ações
 * de `TETO_DO_CANAL_POR_MINUTO`, também pelo canal inteiro.
 *
 * O IP é o salto que a borda escreveu (`ipDoCliente`), e IPv6 conta pelo /64:
 * um único aparelho costuma ter o bloco inteiro, e contar endereço por
 * endereço daria a ele milhões de baldes.
 *
 * Quem já estourou o próprio balde não gasta o do canal: a ordem é IP primeiro
 * e canal depois, senão um visitante sozinho, insistindo, calaria todos os
 * outros.
 */
export async function passouDoLimite(chave: string, headers: Headers, acao: string, limitePorMinuto: number): Promise<boolean> {
  const origem = origemDoBalde(ipDoCliente(headers));
  const porIp = await checkRateLimit(`site:${acao}:${chave}:${origem}`, limitePorMinuto, 60);
  if (!porIp.allowed) return true;
  const tetoDoCanal = TETO_DO_CANAL_POR_MINUTO[acao];
  if (tetoDoCanal === undefined) return false;
  const doCanal = await checkRateLimit(`site:${acao}:${chave}:canal`, tetoDoCanal, 60);
  if (!doCanal.allowed && doCanal.count === tetoDoCanal + 1) {
    // Uma linha por minuto em que o canal bateu o teto, para quem opera ver
    // que o widget passou a recusar e por quê. A chave do canal é pública.
    logger.warn("[site.limite] o chat do site atingiu o teto do canal neste minuto", {
      acao,
      chave,
      teto_por_minuto: tetoDoCanal,
    });
  }
  return !doCanal.allowed;
}

function origemDoBalde(ip: string | null): string {
  if (ip === null) return "sem-ip";
  if (isIP(ip) !== 6) return ip;
  const grupos = expandirIpv6(ip);
  return grupos ? `${grupos.slice(0, 4).join(":")}::/64` : ip;
}

/** Os 8 grupos de um IPv6, expandindo o `::`. `null` se a forma não fechar. */
function expandirIpv6(ip: string): string[] | null {
  const semZona = ip.split("%")[0]!.toLowerCase();
  if (semZona.includes(".")) return null; // IPv4 embutido: raro aqui, conta inteiro
  const [esquerda, direita] = semZona.split("::");
  const a = esquerda ? esquerda.split(":") : [];
  const b = direita !== undefined && direita !== "" ? direita.split(":") : [];
  const faltam = 8 - a.length - b.length;
  if (semZona.includes("::") ? faltam < 0 : faltam !== 0) return null;
  return [...a, ...Array<string>(semZona.includes("::") ? faltam : 0).fill("0"), ...b].map((g) =>
    g.replace(/^0+(?=.)/, ""),
  );
}
