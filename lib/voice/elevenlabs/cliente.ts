/**
 * NAUTILUS (6.6, parte 1): cliente da ElevenLabs Agents (https://elevenlabs.io/docs).
 *
 * Só o que a ligação da IA usa: criar e atualizar o agente, cadastrar o ramal
 * como tronco SIP de saída, pedir a ligação e ler a conversa depois.
 *
 * Regras que moram aqui:
 * - a chave vai no cabeçalho `xi-api-key`, nunca na URL;
 * - o tronco sai com G.711 fixo (`PCMA/8000`, `PCMU/8000`): com a lista vazia a
 *   ElevenLabs aceita G.729, e a ligação de 11/11/2026 chiou;
 * - o identificador do número precisa ser único na ElevenLabs inteira ("1045"
 *   já existia), então leva o domínio do ramal.
 *
 * Nada aqui loga a chave, a senha do ramal nem o número de destino.
 */

export const ELEVENLABS_BASE = "https://api.elevenlabs.io";
const TIMEOUT_MS = 30_000;

type Fetch = typeof fetch;

export class ErroDaElevenLabs extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly codigo: string | null,
  ) {
    super(message);
    this.name = "ErroDaElevenLabs";
  }
}

export interface RamalParaTronco {
  host: string;
  porta: number | null;
  usuario: string;
  senha: string;
}

export interface TurnoDaConversa {
  role: "user" | "agent";
  message: string | null;
  time_in_call_secs: number | null;
}

export interface ConversaDaElevenLabs {
  status: string;
  transcript: TurnoDaConversa[];
  duracaoS: number | null;
  custo: number | null;
  motivoDoFim: string | null;
  resumo: string | null;
  dados: Record<string, string | null>;
  /** Ferramentas que o agente chamou na conversa (`end_call`, `voicemail_detection`...). */
  ferramentas?: string[];
}

async function chamar(chave: string, caminho: string, init: RequestInit, f: Fetch): Promise<unknown> {
  let resposta: Response;
  try {
    resposta = await f(`${ELEVENLABS_BASE}${caminho}`, {
      ...init,
      headers: { "xi-api-key": chave, "Content-Type": "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const nome = err instanceof Error ? err.name : "";
    const esgotou = nome === "TimeoutError" || nome === "AbortError";
    throw new ErroDaElevenLabs(esgotou ? "a ElevenLabs não respondeu a tempo" : "falha de rede ao falar com a ElevenLabs", null, esgotou ? "tempo_esgotado" : "rede");
  }
  const texto = await resposta.text();
  let corpo: unknown = null;
  try {
    corpo = texto ? JSON.parse(texto) : null;
  } catch {
    corpo = null;
  }
  if (!resposta.ok) {
    const detalhe = (corpo as { detail?: { code?: string; status?: string } } | null)?.detail;
    const codigo = typeof detalhe === "object" && detalhe ? (detalhe.code ?? detalhe.status ?? null) : null;
    throw new ErroDaElevenLabs(`a ElevenLabs recusou o pedido (HTTP ${resposta.status})`, resposta.status, codigo);
  }
  return corpo;
}

/** A chave funciona para agentes? (lista um agente; não cria nada) */
export async function validarChave(chave: string, f: Fetch = fetch): Promise<boolean> {
  try {
    await chamar(chave, "/v1/convai/agents?page_size=1", { method: "GET" }, f);
    return true;
  } catch (err) {
    if (err instanceof ErroDaElevenLabs && (err.status === 401 || err.status === 403)) return false;
    throw err;
  }
}

/** Cria o agente quando não há id; senão atualiza. Devolve o id. */
export async function salvarAgente(
  chave: string,
  agenteId: string | null,
  configuracao: { name: string; conversation_config: unknown },
  f: Fetch = fetch,
): Promise<string> {
  if (agenteId) {
    await chamar(chave, `/v1/convai/agents/${encodeURIComponent(agenteId)}`, { method: "PATCH", body: JSON.stringify(configuracao) }, f);
    return agenteId;
  }
  const corpo = (await chamar(chave, "/v1/convai/agents/create", { method: "POST", body: JSON.stringify(configuracao) }, f)) as { agent_id?: string };
  if (!corpo?.agent_id) throw new ErroDaElevenLabs("a ElevenLabs não devolveu o id do agente", null, "sem_id");
  return corpo.agent_id;
}

/** Identificador do número na ElevenLabs: único na plataforma inteira. */
export function identificadorDoRamal(ramal: Pick<RamalParaTronco, "host" | "usuario">): string {
  const dominio = ramal.host.split(".")[0] ?? ramal.host;
  return `${dominio}-${ramal.usuario}`;
}

function troncoDeSaida(ramal: RamalParaTronco) {
  return {
    address: ramal.porta ? `${ramal.host}:${ramal.porta}` : ramal.host,
    transport: "tcp",
    media_encryption: "disabled",
    credentials: { username: ramal.usuario, password: ramal.senha },
    enabled_codecs: ["PCMA/8000", "PCMU/8000"],
  };
}

/** Cadastra o ramal como tronco de saída, ou atualiza o já cadastrado. Devolve o id do número. */
export async function salvarNumero(chave: string, numeroId: string | null, ramal: RamalParaTronco, rotulo: string, f: Fetch = fetch): Promise<string> {
  if (numeroId) {
    await chamar(chave, `/v1/convai/phone-numbers/${encodeURIComponent(numeroId)}`, { method: "PATCH", body: JSON.stringify({ outbound_trunk_config: troncoDeSaida(ramal) }) }, f);
    return numeroId;
  }
  const corpo = (await chamar(
    chave,
    "/v1/convai/phone-numbers",
    {
      method: "POST",
      body: JSON.stringify({
        provider: "sip_trunk",
        label: rotulo,
        phone_number: identificadorDoRamal(ramal),
        outbound_trunk_config: troncoDeSaida(ramal),
      }),
    },
    f,
  )) as { phone_number_id?: string };
  if (!corpo?.phone_number_id) throw new ErroDaElevenLabs("a ElevenLabs não devolveu o id do número", null, "sem_id");
  return corpo.phone_number_id;
}

/** Pede a ligação. Devolve o id da conversa, que é por onde ela é acompanhada. */
export async function pedirLigacao(
  chave: string,
  pedido: {
    agenteId: string;
    numeroId: string;
    destino: string;
    prompt: string;
    variaveis: Record<string, string>;
    /** Palavras que a transcrição ao vivo deve esperar ouvir (o nome da pessoa, a empresa). */
    palavrasChave?: readonly string[];
  },
  f: Fetch = fetch,
): Promise<{ conversaId: string }> {
  const digitos = pedido.destino.replace(/\D/g, "");
  if (digitos.length < 10) throw new ErroDaElevenLabs("número de destino inválido", null, "numero_invalido");
  const corpo = (await chamar(
    chave,
    "/v1/convai/sip-trunk/outbound-call",
    {
      method: "POST",
      body: JSON.stringify({
        agent_id: pedido.agenteId,
        agent_phone_number_id: pedido.numeroId,
        to_number: `+${digitos}`,
        conversation_initiation_client_data: {
          conversation_config_override: {
            agent: { prompt: { prompt: pedido.prompt } },
            ...(pedido.palavrasChave?.length ? { asr: { keywords: [...pedido.palavrasChave] } } : {}),
          },
          dynamic_variables: pedido.variaveis,
        },
      }),
    },
    f,
  )) as { success?: boolean; conversation_id?: string | null; message?: string };
  if (!corpo?.success || !corpo.conversation_id) {
    throw new ErroDaElevenLabs("a ElevenLabs não iniciou a ligação", null, "nao_iniciou");
  }
  return { conversaId: corpo.conversation_id };
}

/** Lê a conversa. `status` é `initiated`, `in-progress`, `processing`, `done` ou `failed`. */
export async function lerConversa(chave: string, conversaId: string, f: Fetch = fetch): Promise<ConversaDaElevenLabs> {
  const d = (await chamar(chave, `/v1/convai/conversations/${encodeURIComponent(conversaId)}`, { method: "GET" }, f)) as {
    status?: string;
    transcript?: Array<{ role?: string; message?: string | null; time_in_call_secs?: number | null; tool_calls?: Array<{ tool_name?: string }> | null }>;
    metadata?: { call_duration_secs?: number; cost?: number; termination_reason?: string };
    analysis?: { transcript_summary?: string; data_collection_results?: Record<string, { value?: unknown }> };
  };
  const dados: Record<string, string | null> = {};
  for (const [nome, item] of Object.entries(d.analysis?.data_collection_results ?? {})) {
    const valor = item?.value;
    dados[nome] = valor === null || valor === undefined ? null : String(valor);
  }
  return {
    status: d.status ?? "desconhecido",
    transcript: (d.transcript ?? [])
      .filter((t) => t.role === "user" || t.role === "agent")
      .map((t) => ({ role: t.role as "user" | "agent", message: t.message ?? null, time_in_call_secs: t.time_in_call_secs ?? null })),
    duracaoS: typeof d.metadata?.call_duration_secs === "number" ? d.metadata.call_duration_secs : null,
    custo: typeof d.metadata?.cost === "number" ? d.metadata.cost : null,
    motivoDoFim: d.metadata?.termination_reason ?? null,
    resumo: d.analysis?.transcript_summary ?? null,
    dados,
    ferramentas: (d.transcript ?? []).flatMap((t) => (t.tool_calls ?? []).map((c) => c.tool_name ?? "")).filter(Boolean),
  };
}
