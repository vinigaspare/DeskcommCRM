/**
 * Rate limit da superfície de autenticação (issue #64).
 *
 * O `checkRateLimit` já existia e era usado em dois pontos (webhook de captação
 * e dispatcher de IA); login, signup, recuperação de senha e aceite de convite
 * ficaram sem nenhum limite — força bruta de senha e enumeração de token saíam
 * de graça. Aqui só se aplica o que já existe.
 *
 * Duas contagens por tentativa, quando há identificador:
 *  - por IP: barra o atacante que varre muitas contas de um lugar só;
 *  - por identificador (hash do e-mail, token): barra o ataque distribuído
 *    contra UMA conta, que a contagem por IP não vê.
 *
 * O identificador entra SEMPRE hasheado — chave de Redis é lugar de dado
 * opaco, não de e-mail de cliente.
 *
 * Janela FIXA (é o que `checkRateLimit` implementa: `INCR` + `EXPIRE`), então
 * uma rajada na virada da janela passa em dobro. É limite de abuso, não de
 * precisão — e sem Upstash configurado o contador cai para memória do processo,
 * o que degrada em instalação de nó único mas não deixa a porta escancarada.
 */
import { createHash } from "node:crypto";
import { headers } from "next/headers";

import { checkRateLimit, peekRateLimit, zerarRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { ipDoCliente } from "@/lib/http/ip-do-cliente";

export interface AuthRateLimits {
  /** Tentativas por IP na janela. */
  ip: number;
  /**
   * Tentativas por identificador na janela (omita para não contar por ele).
   * Nos baldes de FALHA (`contaBloqueadaPorFalhas`), é o teto do par conta e
   * origem: as falhas de um mesmo IP contra a mesma conta.
   */
  id?: number;
  /**
   * Só nos baldes de falha: o teto de TODAS as origens somadas contra a conta.
   * Mais alto que `id` de propósito (ver `contaBloqueadaPorFalhas`).
   */
  contaTotal?: number;
  windowSec: number;
}


function opaque(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex").slice(0, 32);
}

/**
 * `true` = barre a tentativa.
 *
 * @param action rótulo do bucket (`login`, `signup`, `reset`, `invite_accept`)
 * @param identifier e-mail ou token da tentativa; hasheado antes de virar chave
 */
export async function authRateLimited(
  action: string,
  identifier: string | null,
  limits: AuthRateLimits,
  /** Os cabeçalhos da requisição, para quem os tem à mão (route handler). Sem eles, `headers()` do Next. */
  cabecalhos?: Headers,
): Promise<boolean> {
  const ip = ipDoCliente(cabecalhos ?? (await headers()));

  // SEM IP identificável, o limite por IP não entra — e isto é decisão de
  // segurança, não relaxamento.
  //
  // O teto por IP existe para ISOLAR uma origem: barrar quem varre muitas contas
  // de um lugar só. Quando o header não chega, não há origem para isolar, e a
  // versão anterior jogava todo mundo num ÚNICO balde global (`opaque("sem-ip")`).
  // O efeito é o oposto do pretendido: o atacante não fica isolado (ele divide o
  // balde com as vítimas) e 60 requisições anônimas trancam o login da instalação
  // INTEIRA. Vira um DoS de custo zero contra a própria empresa.
  //
  // E o caso não é hipotético: o kit self-host expõe o app direto, sem proxy
  // (`docker-compose.prod.yml`), então `x-forwarded-for` não existe em nenhuma
  // instalação padrão — ou seja, o balde global era o caminho NORMAL, não a exceção.
  //
  // O que barra força bruta de senha continua valendo integralmente: o contador por
  // CONTA (`contaBloqueadaPorFalhas`), que não depende de IP nenhum e é justamente o
  // desenhado para o ataque distribuído.
  if (ip !== null) {
    const byIp = await checkRateLimit(`auth:${action}:ip:${opaque(ip)}`, limits.ip, limits.windowSec);
    if (!byIp.allowed) return true;
  }

  if (identifier && limits.id !== undefined) {
    const byId = await checkRateLimit(
      `auth:${action}:id:${opaque(identifier)}`,
      limits.id,
      limits.windowSec,
    );
    if (!byId.allowed) return true;
  }

  return false;
}

/**
 * Limites por superfície. Números escolhidos para não estorvar uso humano
 * normal e ainda assim tirar o custo-zero do ataque:
 *  - login: quem erra a senha 5 vezes na mesma conta em 5 min quase sempre é
 *    script; o teto por IP é mais folgado por causa de NAT corporativo.
 *  - signup e convite: fluxos raros por pessoa, teto baixo.
 */
/** Teto de produção por IP no login. Congelado por teste — ver `LOGIN_IP_DEFAULT` abaixo. */
const LOGIN_IP_DEFAULT = 60;

/**
 * O teto por IP do login é o ÚNICO limite configurável, e existe por um defeito
 * de ambiente, não de produto: no CI todo teste sai do mesmo IP por construção
 * (um runner), então 28 specs × vários logins estouram 60/5min e o e2e reprova
 * com "Muitas tentativas" — foi o que derrubou `risk-radar` (13ª de 15 na parte 1).
 *
 * Por que afrouxar ISTO é seguro, e afrouxar o resto não seria: o limite que
 * barra brute force é o de FALHAS por conta (`id`, 5 falhas do mesmo IP na
 * mesma conta em 5 min, e `contaTotal`, 30 de todas as origens somadas), e ele
 * NÃO é configurável: continua valendo inclusive para quem distribui as
 * tentativas por muitos IPs. O teto por IP é anti-flood genérico, já folgado de propósito
 * por causa de NAT corporativo; no CI o "NAT" é o runner inteiro.
 *
 * Valor inválido ou ausente cai no default de produção: a falha é fechada.
 */
function loginIpLimit(): number {
  const bruto = process.env.AUTH_RATE_LIMIT_LOGIN_IP;
  if (bruto === undefined) return LOGIN_IP_DEFAULT;
  const n = Number.parseInt(bruto, 10);
  return Number.isFinite(n) && n > 0 ? n : LOGIN_IP_DEFAULT;
}

export const AUTH_LIMITS = {
  // `id` conta as falhas do par conta e IP; `contaTotal`, as de todas as
  // origens juntas (ver `contaBloqueadaPorFalhas`).
  login: { ip: loginIpLimit(), id: 5, contaTotal: 30, windowSec: 300 },
  signup: { ip: 20, windowSec: 3600 },
  reset: { ip: 30, id: 3, windowSec: 3600 },
  invite_accept: { ip: 60, windowSec: 3600 },
  // Recuperação do primeiro acesso: o teto mais apertado da lista, e de
  // propósito. Cada acerto CRIA uma organização, e o caminho legítimo é
  // usado UMA vez na vida de uma conta — 3 por hora por identidade já é
  // folga para quem errou o nome duas vezes.
  org_recovery: { ip: 5, id: 3, windowSec: 3600 },
  // Código de recuperação do segundo fator: cada acerto remove todos os
  // fatores da conta. `ip` conta toda tentativa (cada uma custa uma busca de
  // conta com a chave de serviço); `id` e `contaTotal` contam só as erradas,
  // pelo par conta e IP e pela conta inteira. Quem usa o caminho legítimo usa
  // um código, uma vez.
  recovery_code: { ip: 20, id: 5, contaTotal: 20, windowSec: 3600 },
} satisfies Record<string, AuthRateLimits>;

export const __LOGIN_IP_DEFAULT_PARA_TESTE = LOGIN_IP_DEFAULT;

/**
 * `true` só na primeira vez que o par (rótulo, identificador) aparece na janela.
 *
 * Existe para a AUDITORIA das recusas, não para barrar ninguém: a recusa por
 * teto acontece a cada pedido, mas escrever uma linha permanente em
 * `api_audit_log` a cada pedido recusado deixava quem está sendo barrado
 * encher a trilha de auditoria. A primeira recusa da janela fica registrada;
 * as seguintes não escrevem. É o mesmo `INCR` com prazo dos outros baldes, com
 * teto 1. Falha aberta: sem contador, registra (perder uma linha de auditoria
 * é pior do que gravar uma a mais).
 */
export async function primeiraVezNaJanela(
  rotulo: string,
  identificador: string,
  windowSec: number,
): Promise<boolean> {
  try {
    const r = await checkRateLimit(`auth:${rotulo}:${opaque(identificador)}`, 1, windowSec);
    return r.allowed;
  } catch {
    return true;
  }
}

/**
 * Bloqueio por FALHA (login e código de recuperação).
 *
 * `authRateLimited` conta toda tentativa: certo para IP, errado para conta,
 * porque quem digita a senha certa não pode gastar o próprio orçamento de
 * bloqueio. Aqui a consulta vem antes do provedor (só assim o ataque é barrado
 * antes de acontecer) e o incremento vem depois, apenas quando a tentativa
 * errou.
 *
 * DOIS baldes, e é isto que impede um estranho de trancar a conta de outra
 * pessoa sabendo só o e-mail dela:
 *
 *  - o PAR conta e origem (`limits.id`, 5 no login): quem erra daqui fica
 *    barrado daqui. As falhas de um IP não trancam a dona da conta, que entra
 *    de outro lugar;
 *  - a CONTA inteira (`limits.contaTotal`, 30 no login): o teto de todas as
 *    origens somadas, que segue barrando a adivinhação distribuída por muitos
 *    IPs. Ele é bem mais alto que o do par, então trancar a conta por ele exige
 *    muitas origens diferentes, cada uma limitada ao seu próprio par.
 *
 * Sem IP identificável (raro: sem proxy o Next preenche o `x-forwarded-for`
 * com o endereço do socket), o par vira "conta e origem desconhecida", que é
 * o comportamento de antes desta separação. A redefinição de senha limpa os
 * dois baldes da conta (`limparFalhasDaConta`).
 */
export async function contaBloqueadaPorFalhas(
  email: string,
  limits: AuthRateLimits,
  acao = "login",
): Promise<boolean> {
  const ip = ipDoCliente(await headers());
  if (limits.id !== undefined) {
    const doPar = await peekRateLimit(chaveDeFalhaDoPar(acao, email, ip), limits.windowSec);
    if (doPar >= limits.id) return true;
  }
  if (limits.contaTotal !== undefined) {
    const daConta = await peekRateLimit(chaveDeFalhaDaConta(acao, email), limits.windowSec);
    if (daConta >= limits.contaTotal) return true;
  }
  return false;
}

/** Registra uma tentativa errada nos dois baldes da conta. */
export async function registrarFalhaDeLogin(
  email: string,
  limits: AuthRateLimits,
  acao = "login",
): Promise<void> {
  const ip = ipDoCliente(await headers());
  if (limits.id !== undefined) {
    await checkRateLimit(chaveDeFalhaDoPar(acao, email, ip), limits.id, limits.windowSec);
  }
  if (limits.contaTotal !== undefined) {
    await checkRateLimit(chaveDeFalhaDaConta(acao, email), limits.contaTotal, limits.windowSec);
  }
}

/**
 * Zera o contador de falhas da conta: o total e o par da origem atual.
 *
 * Chamada quando a pessoa PROVA a posse da conta por outro caminho (concluiu a
 * redefinição de senha pelo link do e-mail). Os pares das outras origens
 * ficam: quem errou de lá continua barrado de lá, e não atinge a dona.
 */
export async function limparFalhasDaConta(
  email: string,
  limits: AuthRateLimits,
  acao = "login",
): Promise<void> {
  const ip = ipDoCliente(await headers());
  await zerarRateLimit(chaveDeFalhaDaConta(acao, email), limits.windowSec);
  await zerarRateLimit(chaveDeFalhaDoPar(acao, email, ip), limits.windowSec);
}

function chaveDeFalhaDaConta(acao: string, email: string): string {
  return `auth:${acao}_fail:id:${opaque(email)}`;
}

function chaveDeFalhaDoPar(acao: string, email: string, ip: string | null): string {
  return `auth:${acao}_fail:par:${opaque(`${email.trim().toLowerCase()}|${ip ?? "sem-ip"}`)}`;
}

/**
 * Bloqueio por falha de TOKEN DE API (`dsk_...`) — o MCP não tinha nenhum
 * (issue #1447).
 *
 * O login já contava falhas; o token de máquina, não. `validateBearerToken`
 * recusava e seguia, e cada recusa custava um lookup em `api_tokens` — então a
 * mesma origem podia varrer tokens para sempre a custo zero. Dois baldes,
 * porque são dois ataques diferentes:
 *
 *   - por ORIGEM (`api_token_fail:ip`): quem ADIVINHA — cabeçalho ausente ou
 *     torto, `dsk_` malformado, hash desconhecido. É o freio de quem varre de
 *     um lugar só.
 *   - pelo VALOR APRESENTADO (`api_token_fail:token`, hash SHA256 do que veio
 *     no header): quem REPETE o mesmo chute, ou o mesmo token já morto
 *     (revogado, expirado), trocando de IP a cada tentativa — o espelho do
 *     caso acima, que o balde por IP vê como "1 falha por IP" e não barra.
 *
 * `revoked`/`expired` NÃO debitam o balde por origem: quem apresenta um token
 * que existiu não está adivinhando, e transformar cliente desatualizado em
 * bloqueio por IP puniria NAT corporativo — exatamente o que `authRateLimited`
 * evita. Eles debitam só o balde do valor apresentado, que não afeta mais
 * ninguém.
 *
 * `lookup_failed` não conta em balde nenhum: a falha é nossa (banco fora), e
 * indisponibilidade de infraestrutura não pode virar bloqueio de cliente.
 *
 * Sem Redis de pé a contagem cai para a memória do processo — vira teto por
 * instância, o mesmo aviso que o resto deste módulo já carrega. As funções
 * aqui falham ABERTO: erro ao consultar o teto não pode virar 500 no meio da
 * autenticação — o que ele protege é custo, não acesso.
 */
export interface TokenFailureLimits {
  /** Teto por origem, por janela. */
  ip: number;
  /** Teto por valor apresentado, por janela. */
  token: number;
  windowSec: number;
}

export const TOKEN_FAILURE_LIMITS: TokenFailureLimits = { ip: 30, token: 5, windowSec: 300 };

export interface FalhaDeTokenOpcoes {
  /** `true` (default) = também debita o balde por origem: quem ADIVINHOU. */
  contaNoIp?: boolean;
}

function tokenFailureIpKey(ip: string): string {
  return `api_token_fail:ip:${opaque(ip)}`;
}

function tokenFailureValueKey(plaintext: string): string {
  return `api_token_fail:token:${opaque(plaintext)}`;
}

/**
 * `true` = teto estourado, barre ANTES de resolver o token.
 *
 * Consulta sem incrementar: quem incrementa é `registrarFalhaDeToken`, e só
 * quando a tentativa realmente falhou. Acerto não paga imposto.
 */
export async function tokenFailureLimited(
  plaintext: string | null,
  limits: TokenFailureLimits = TOKEN_FAILURE_LIMITS,
): Promise<boolean> {
  try {
    const ip = ipDoCliente(await headers());
    if (ip !== null && (await peekRateLimit(tokenFailureIpKey(ip), limits.windowSec)) >= limits.ip) {
      return true;
    }
    if (
      plaintext !== null &&
      (await peekRateLimit(tokenFailureValueKey(plaintext), limits.windowSec)) >= limits.token
    ) {
      return true;
    }
    return false;
  } catch (err) {
    console.error(
      "[auth.rate-limit] teto de token indisponível (falha aberta)",
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}

/**
 * Registra a tentativa que FALHOU.
 *
 * @param plaintext valor apresentado; `null` quando não veio token nenhum
 *   (cabeçalho ausente/malformado) — aí só o balde por origem existe.
 */
export async function registrarFalhaDeToken(
  plaintext: string | null,
  opcoes: FalhaDeTokenOpcoes = {},
  limits: TokenFailureLimits = TOKEN_FAILURE_LIMITS,
): Promise<void> {
  const contaNoIp = opcoes.contaNoIp ?? true;
  try {
    if (contaNoIp) {
      const ip = ipDoCliente(await headers());
      if (ip !== null) {
        await checkRateLimit(tokenFailureIpKey(ip), limits.ip, limits.windowSec);
      }
    }
    if (plaintext !== null) {
      await checkRateLimit(tokenFailureValueKey(plaintext), limits.token, limits.windowSec);
    }
  } catch (err) {
    console.error(
      "[auth.rate-limit] falha ao registrar tentativa de token (falha aberta)",
      err instanceof Error ? err.message : err,
    );
  }
}
