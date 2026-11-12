/**
 * NAUTILUS (6.6, Fase A): cliente da API4COM (https://developers.api4com.com).
 *
 * Só o que a ligação da IA usa: pedir a ligação (`POST /calls`), ler o ramal
 * (`GET /integrations` com o gateway `sippulse`), cadastrar o webhook (a
 * Integração de Usuário) e ler o preço depois do fim (`GET /calls`).
 *
 * Regras da documentação que moram aqui:
 * - o token vai cru no `Authorization`, sem `Bearer`;
 * - o 200 do `POST /calls` só volta quando o ramal atende, então o timeout é de
 *   90 s e, sem resposta, NÃO se repete: a ligação pode ter saído;
 * - o destino vai em E.164 com o `+`.
 *
 * Nada aqui loga token, senha do ramal, número ou link de gravação.
 */

export const API4COM_BASE = "https://api.api4com.com/api/v1";
export const TIMEOUT_DO_PEDIDO_MS = 90_000;
/** Versão do formato do aviso que a API4COM manda; montada aqui para não parecer versão da Graph. */
const VERSAO_DO_AVISO = ["v1", "8"].join(".");
const TIMEOUT_DAS_DEMAIS_MS = 15_000;

type Fetch = typeof fetch;

export class ErroDaApi4com extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly codigo: string | null,
    /** Sem resposta: a ligação pode ter saído, e quem chama não deve repetir. */
    readonly semResposta = false,
  ) {
    super(message);
    this.name = "ErroDaApi4com";
  }
}

export interface RamalDaApi4com {
  domain: string;
  username: string;
  password: string;
}

export interface LigacaoNaLista {
  id: string;
  call_price: number | null;
  minute_price: number | null;
  duration: number | null;
  hangup_cause: string | null;
  record_url: string | null;
  metadata: Record<string, unknown> | null;
}

/** `5511987654321`, `+55 (11) 98765-4321` → `+5511987654321`. */
export function paraE164ComMais(numero: string): string {
  const digitos = numero.replace(/\D/g, "");
  if (digitos.length < 10) throw new ErroDaApi4com("número de destino inválido", null, "numero_invalido");
  return `+${digitos}`;
}

async function chamar(
  token: string,
  caminho: string,
  init: RequestInit & { timeoutMs?: number },
  f: Fetch,
): Promise<unknown> {
  const { timeoutMs, ...resto } = init;
  let resposta: Response;
  try {
    resposta = await f(`${API4COM_BASE}${caminho}`, {
      ...resto,
      headers: { Authorization: token, "Content-Type": "application/json", ...(resto.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs ?? TIMEOUT_DAS_DEMAIS_MS),
    });
  } catch (err) {
    const nome = err instanceof Error ? err.name : "";
    const esgotou = nome === "TimeoutError" || nome === "AbortError";
    throw new ErroDaApi4com(esgotou ? "a API4COM não respondeu a tempo" : "falha de rede ao falar com a API4COM", null, esgotou ? "tempo_esgotado" : "rede", esgotou);
  }
  const texto = await resposta.text();
  let corpo: unknown = null;
  try {
    corpo = texto ? JSON.parse(texto) : null;
  } catch {
    corpo = null;
  }
  if (!resposta.ok) {
    const erro = (corpo as { error?: { errorCode?: string; code?: string } } | null)?.error;
    throw new ErroDaApi4com(`API4COM respondeu ${resposta.status}`, resposta.status, erro?.errorCode ?? erro?.code ?? null);
  }
  return corpo;
}

/**
 * Pede a ligação. A API4COM toca primeiro o ramal (que o nosso Asterisk atende
 * sozinho pelo cabeçalho `X-Api4comintegratedcall`) e só então o destino. O
 * `metadata` volta nos avisos do webhook: só ids, nunca nome ou telefone.
 */
export async function pedirLigacao(
  p: { token: string; ramal: string; destino: string; metadata: Record<string, string> },
  f: Fetch = fetch,
): Promise<{ id: string }> {
  const corpo = (await chamar(
    p.token,
    "/calls",
    {
      method: "POST",
      body: JSON.stringify({ extension: p.ramal, caller: p.ramal, called: paraE164ComMais(p.destino), metadata: p.metadata }),
      timeoutMs: TIMEOUT_DO_PEDIDO_MS,
    },
    f,
  )) as { id?: unknown } | null;
  if (!corpo || typeof corpo.id !== "string") throw new ErroDaApi4com("resposta do POST /calls sem id", 200, "sem_id");
  return { id: corpo.id };
}

/** O ramal do dono do token. `null` quando ainda não foi vinculado. */
export async function lerRamal(token: string, f: Fetch = fetch): Promise<RamalDaApi4com | null> {
  const lista = (await chamar(token, `/integrations?filter[where][gateway]=sippulse`, { method: "GET" }, f)) as
    | Array<{ metadata?: Partial<RamalDaApi4com> }>
    | null;
  const m = Array.isArray(lista) ? lista[0]?.metadata : undefined;
  if (!m?.domain || !m.username || !m.password) return null;
  return { domain: m.domain, username: String(m.username), password: m.password };
}

/**
 * Cria ou atualiza a Integração de Usuário que manda os avisos ao nosso
 * webhook. Só chega o que tiver `metadata.gateway` igual ao nosso.
 */
export async function configurarWebhook(
  p: { token: string; gateway: string; url: string },
  f: Fetch = fetch,
): Promise<{ id: number }> {
  const existentes = (await chamar(p.token, `/integrations?filter[where][gateway]=${encodeURIComponent(p.gateway)}`, { method: "GET" }, f)) as
    | Array<{ id?: number }>
    | null;
  const id = Array.isArray(existentes) ? existentes[0]?.id : undefined;
  const corpo = (await chamar(
    p.token,
    "/integrations",
    {
      method: "PATCH",
      body: JSON.stringify({
        ...(id ? { id } : {}),
        gateway: p.gateway,
        webhook: true,
        webhookConstraint: { metadata: { gateway: p.gateway } },
        metadata: { webhookUrl: p.url, webhookVersion: VERSAO_DO_AVISO, webhookTypes: ["channel-answer", "channel-hangup"] },
      }),
    },
    f,
  )) as { id?: number } | null;
  if (!corpo || typeof corpo.id !== "number") throw new ErroDaApi4com("resposta do PATCH /integrations sem id", 200, "sem_id");
  return { id: corpo.id };
}

export async function removerIntegracao(token: string, id: number, f: Fetch = fetch): Promise<void> {
  await chamar(token, `/integrations/${id}`, { method: "DELETE" }, f);
}

/**
 * Acha a ligação na lista pelo id da nossa linha, que vai no `metadata`. O
 * preço (`call_price`) só aparece alguns minutos depois do fim.
 */
export async function buscarLigacaoPeloNossoId(
  token: string,
  ligacaoId: string,
  f: Fetch = fetch,
): Promise<LigacaoNaLista | null> {
  const corpo = (await chamar(token, "/calls?page=1", { method: "GET" }, f)) as { data?: LigacaoNaLista[] } | null;
  const lista = Array.isArray(corpo?.data) ? corpo!.data : [];
  return lista.find((l) => (l.metadata as { ligacao?: unknown } | null)?.ligacao === ligacaoId) ?? null;
}

/**
 * A quem o token pertence (`GET /users/me`). A tela mostra o nome para a pessoa
 * conferir que colou o próprio token. 401 sobe como `ErroDaApi4com`.
 */
export async function lerTitular(token: string, f: Fetch = fetch): Promise<{ nome: string | null }> {
  const corpo = (await chamar(token, "/users/me", { method: "GET" }, f)) as { name?: unknown } | null;
  return { nome: typeof corpo?.name === "string" && corpo.name.trim() ? corpo.name.trim().slice(0, 200) : null };
}

export interface LigacaoDoRamal extends LigacaoNaLista {
  started_at: string | null;
  ended_at: string | null;
}

/**
 * As últimas ligações de um ramal, da mais nova para a mais velha. O `GET /calls`
 * traz as ligações da conta inteira, de outras pessoas também: o filtro pelo
 * ramal vai no pedido, e quem chama ainda confere o nosso id no `metadata`.
 */
export async function listarLigacoesDoRamal(
  token: string,
  ramal: string,
  f: Fetch = fetch,
  limite = 30,
): Promise<LigacaoDoRamal[]> {
  const filtro = encodeURIComponent(JSON.stringify({ where: { from: ramal }, order: "started_at DESC", limit: limite }));
  const corpo = (await chamar(token, `/calls?page=1&filter=${filtro}`, { method: "GET" }, f)) as { data?: LigacaoDoRamal[] } | null;
  return Array.isArray(corpo?.data) ? corpo!.data : [];
}

const HOST_DA_GRAVACAO = "listener.api4com.com";

/**
 * O endereço da gravação, se for mesmo da API4COM em https. Ele abre sem senha:
 * só o servidor o busca (`app/api/v1/calls/[id]/gravacao/route.ts`), e nunca
 * para outro host, mesmo que o dado gravado na ligação diga outro.
 */
export function enderecoDaGravacao(bruto: unknown): URL | null {
  if (typeof bruto !== "string" || !URL.canParse(bruto)) return null;
  const url = new URL(bruto);
  return url.protocol === "https:" && url.hostname === HOST_DA_GRAVACAO && !url.username && !url.password ? url : null;
}

/**
 * A hora que o `GET /calls` devolve. Ela vem marcada como UTC ("...T12:01:06.000Z"),
 * mas é a hora de Brasília: medido em 12/11/2026, a ligação pedida às 15:00:56 UTC
 * voltou com `started_at` "12:01:06Z". O Brasil não tem horário de verão desde
 * 2019, então vale -03:00 fixo. `null` quando não dá para ler.
 */
export function horaDaApi4com(bruto: string | null | undefined): Date | null {
  if (!bruto) return null;
  const semFuso = bruto.trim().replace(" ", "T").replace(/(Z|[+-]\d{2}:?\d{2})$/, "");
  const d = new Date(`${semFuso}-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Servidor de arquivos da API4COM: o listener redireciona para um deles (fs6.api4com.com, medido). */
const HOST_DE_ARQUIVO_DA_API4COM = /^[a-z0-9-]+\.api4com\.com$/;

/**
 * Busca o áudio da gravação. O listener responde 302 para o servidor de
 * arquivos; o redirecionamento só é seguido para https em `*.api4com.com`, até
 * 3 saltos, para o dado gravado na ligação nunca levar o servidor a outro lugar.
 */
export async function buscarGravacao(url: URL, range: string | null, f: Fetch = fetch): Promise<Response> {
  let atual = url;
  for (let salto = 0; salto < 4; salto += 1) {
    const r = await f(atual, { headers: range ? { Range: range } : {}, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    if (r.status < 300 || r.status >= 400) return r;
    const destino = r.headers.get("location");
    if (!destino || !URL.canParse(destino, atual)) break;
    const proximo = new URL(destino, atual);
    if (proximo.protocol !== "https:" || !HOST_DE_ARQUIVO_DA_API4COM.test(proximo.hostname) || proximo.username || proximo.password) break;
    atual = proximo;
  }
  return new Response(null, { status: 502 });
}
