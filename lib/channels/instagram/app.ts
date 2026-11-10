/**
 * NAUTILUS: O APP DA META DO INSTAGRAM — credenciais, endereços e assinaturas.
 *
 * Um app só para a instalação inteira ("Nautilus CRM" no painel da Meta). O ID
 * e a chave secreta são do quadro do INSTAGRAM na página "Configuração da API
 * com login do Instagram", não os de Configurações → Básico: com a chave errada
 * todo evento é recusado sem aviso (lição do Motor de DM). Os dois moram em
 * `platform_config` e o administrador da plataforma grava pela tela.
 *
 * O `state` do login carrega a empresa e a pessoa ASSINADOS: o retorno do
 * Instagram chega sem o cookie da sessão (SameSite estrito), e é pela
 * assinatura que a rota sabe para quem gravar.
 *
 * A assinatura prova a origem do `state`, não quem o trouxe de volta. Por isso
 * o login começa gravando no navegador um cookie de vínculo (o de
 * `lib/agenda/google/vinculo.ts`, assinado sobre o nonce) no caminho do
 * retorno, e o retorno só aceita o `state` que volta para o mesmo navegador. O
 * nonce é queimado no uso. Consequência: o login precisa começar no MESMO
 * endereço em que o retorno chega. Com `INSTAGRAM_URL_PUBLICA` apontando para
 * outro endereço (o desvio `/local/` do teste), a pessoa abre o app por esse
 * endereço para conectar.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { assinarVinculo } from "@/lib/agenda/google/vinculo";

import { env } from "@/lib/env";
import { valorDaInstalacao } from "@/lib/instalacao/config";


export const CAMINHO_DO_RETORNO = "/api/v1/canal-instagram/retorno";
export const CAMINHO_DO_WEBHOOK = "/api/v1/webhooks/instagram";

export interface AppDoInstagram {
  appId: string;
  appSecret: string;
}

export async function appDoInstagram(): Promise<AppDoInstagram | null> {
  // Nome literal da chave: é assim que o teste do painel acha o leitor de cada
  // campo editável (`painel-nao-promete-o-que-nao-cumpre`).
  const [id, segredo] = await Promise.all([
    valorDaInstalacao("INSTAGRAM_APP_ID"),
    valorDaInstalacao("INSTAGRAM_APP_SECRET"),
  ]);
  const appId = id.valor?.trim();
  const appSecret = segredo.valor?.trim();
  return appId && appSecret ? { appId, appSecret } : null;
}

/**
 * O endereço público que a Meta enxerga, nesta ordem:
 * 1. `INSTAGRAM_URL_PUBLICA`, gravada pela tela (o teste local usa o desvio
 *    `/local/` do crm-teste; apagar a chave volta ao endereço do app);
 * 2. `META_WEBHOOK_BASE_URL`, quando a instalação separa a URL pública da interna;
 * 3. a URL do app.
 * O login e o retorno leem o mesmo valor: a Meta exige a URI de retorno igual
 * nas duas pontas.
 */
export async function basePublica(): Promise<string> {
  const { valor } = await valorDaInstalacao("INSTAGRAM_URL_PUBLICA");
  return (valor?.trim() || env.META_WEBHOOK_BASE_URL || env.NEXT_PUBLIC_APP_URL).replace(/\/+$/, "");
}

export async function urlDoRetorno(): Promise<string> {
  return `${await basePublica()}${CAMINHO_DO_RETORNO}`;
}

export async function urlDoWebhook(): Promise<string> {
  return `${await basePublica()}${CAMINHO_DO_WEBHOOK}`;
}

function segredoInterno(): string {
  const s = env.INTERNAL_SECRET?.trim() ?? "";
  if (s.length < 16) throw new Error("INTERNAL_SECRET curto demais para assinar o login do Instagram");
  return s;
}

function hmac(prefixo: string, carga: string): Buffer {
  return createHmac("sha256", segredoInterno()).update(prefixo + carga, "utf8").digest();
}

/**
 * O "Verificar token" que a Meta pede ao cadastrar o webhook. Derivado do
 * segredo interno: o mesmo em toda rodada, sem chave nova para guardar.
 */
export function tokenDeVerificacao(): string {
  return hmac("nautilus:instagram-webhook-verify:v1:", "").toString("hex").slice(0, 32);
}

const PREFIXO_DO_ESTADO = "nautilus:instagram-login:v1:";
const VALIDADE_DO_ESTADO_MS = 15 * 60 * 1000;

export interface EstadoDoLogin {
  org: string;
  usuario: string;
  /** Para onde a pessoa volta no fim (a tela de Instagram do app de onde saiu). */
  volta: string;
  /** A sessão de login de quem iniciou (`session_id` do token), para a régua de suporte. */
  sessao?: string;
  exp: number;
  /** O nonce: casa com o cookie de vínculo e é queimado no retorno. */
  n: string;
}

export function assinarEstado(dados: Omit<EstadoDoLogin, "exp" | "n">, agora = Date.now()): string {
  const carga: EstadoDoLogin = {
    ...dados,
    exp: agora + VALIDADE_DO_ESTADO_MS,
    n: randomBytes(16).toString("hex"),
  };
  const corpo = Buffer.from(JSON.stringify(carga), "utf8").toString("base64url");
  return `${corpo}.${hmac(PREFIXO_DO_ESTADO, corpo).toString("base64url")}`;
}

export function lerEstado(estado: string, agora = Date.now()): EstadoDoLogin | null {
  const [corpo, assinatura] = estado.split(".");
  if (!corpo || !assinatura) return null;
  const esperada = hmac(PREFIXO_DO_ESTADO, corpo);
  const recebida = Buffer.from(assinatura, "base64url");
  if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
  try {
    const d = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Partial<EstadoDoLogin>;
    if (typeof d.org !== "string" || typeof d.usuario !== "string" || typeof d.volta !== "string") return null;
    if (typeof d.exp !== "number" || d.exp < agora) return null;
    if (typeof d.n !== "string" || d.n.length < 16) return null;
    return {
      org: d.org,
      usuario: d.usuario,
      volta: d.volta,
      exp: d.exp,
      n: d.n,
      ...(typeof d.sessao === "string" ? { sessao: d.sessao } : {}),
    };
  } catch {
    return null;
  }
}

/** O valor do cookie de vínculo para o nonce deste `state`. */
export function vinculoDoLogin(n: string): string {
  return assinarVinculo(n, segredoInterno());
}

/** O caminho em que o retorno chega, como o navegador o vê: o cookie de vínculo só viaja para ele. */
export async function caminhoDoRetorno(): Promise<string> {
  return new URL(await urlDoRetorno()).pathname;
}

/** O prazo do cookie de vínculo, em segundos: o mesmo do `state`. */
export const VALIDADE_DO_VINCULO_DO_LOGIN_S = VALIDADE_DO_ESTADO_MS / 1000;

/** A chave do nonce na tabela de nonces queimados, separada dos outros fluxos. */
export function chaveDoNonceDoLogin(n: string): string {
  return `instagram-login:${n}`;
}

/**
 * O webhook vem assinado com a chave secreta do app (`X-Hub-Signature-256:
 * sha256=<hex>`), calculada sobre o corpo CRU, antes de qualquer `JSON.parse`.
 */
export function assinaturaDoWebhookConfere(corpoCru: string, cabecalho: string | null, appSecret: string): boolean {
  const recebida = (cabecalho ?? "").trim().replace(/^sha256=/i, "");
  if (!/^[0-9a-f]{64}$/i.test(recebida)) return false;
  const esperada = createHmac("sha256", appSecret).update(corpoCru, "utf8").digest();
  return timingSafeEqual(Buffer.from(recebida, "hex"), esperada);
}

/**
 * O `signed_request` que a Meta manda ao cancelar a autorização e ao pedir a
 * exclusão de dados: `<assinatura>.<carga>`, os dois em base64url, HMAC-SHA256
 * da carga com a chave secreta do app.
 */
export function lerPedidoAssinado(pedido: string, appSecret: string): { user_id?: string } | null {
  const [assinatura, carga] = pedido.split(".");
  if (!assinatura || !carga) return null;
  const esperada = createHmac("sha256", appSecret).update(carga, "utf8").digest();
  const recebida = Buffer.from(assinatura, "base64url");
  if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
  // O id vem como número de 17 dígitos, maior que o inteiro seguro do JSON:
  // `JSON.parse` arredondaria. Lido do texto cru.
  const texto = Buffer.from(carga, "base64url").toString("utf8");
  const id = /"user_id"\s*:\s*"?(\d+)"?/.exec(texto)?.[1];
  return { user_id: id };
}
