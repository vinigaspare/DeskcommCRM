/**
 * O que cada operação do node manda ao CRM, sem depender do n8n: é puro, e o
 * teste do CRM (`tests/unit/nautilus-api-publica.test.ts`) confere cada
 * caminho e cada campo contra a especificação gerada dos schemas das rotas.
 */
export type Recurso = "contato" | "conversa" | "mensagem" | "negocio" | "captacao";

export interface Requisicao {
  method: "GET" | "POST" | "PATCH";
  /** O caminho com os parâmetros já trocados; `caminhoDaEspecificacao` é o molde. */
  url: string;
  caminhoDaEspecificacao: string;
  qs?: Record<string, string | number>;
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
  /** A captação usa o token do caminho, não o cabeçalho Authorization. */
  semToken?: boolean;
}

export type Parametros = Record<string, unknown>;

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const semVazios = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v !== undefined && v !== null));

/** Campos extras em JSON (texto do n8n ou objeto já pronto). */
function objetoExtra(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  if (typeof v === "string" && v.trim()) {
    const lido = JSON.parse(v) as unknown;
    if (lido && typeof lido === "object" && !Array.isArray(lido)) return lido as Record<string, unknown>;
    throw new Error("Os campos extras precisam ser um objeto JSON, como {\"origem\": \"site\"}");
  }
  return {};
}

/**
 * Reais em texto viram centavos. Com vírgula, ela é a decimal e o ponto é de
 * milhar ("1.500,90" → 150090); sem vírgula, o ponto é a decimal ("1500.9").
 */
export function centavos(valor: string): number {
  const numero = valor.includes(",") ? valor.replace(/\./g, "").replace(",", ".") : valor;
  const reais = Number(numero);
  if (!Number.isFinite(reais)) throw new Error(`Valor inválido: ${valor}`);
  return Math.round(reais * 100);
}

const etiquetas = (v: unknown) =>
  texto(v)
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

export function montarRequisicao(recurso: Recurso, operacao: string, p: Parametros): Requisicao {
  if (recurso === "contato" && operacao === "listar") {
    return {
      method: "GET",
      url: "/api/v1/contacts",
      caminhoDaEspecificacao: "/api/v1/contacts",
      qs: semVazios({ search: texto(p.busca), tag: texto(p.etiqueta), limit: Number(p.limite) || 25 }) as Record<
        string,
        string | number
      >,
    };
  }
  if (recurso === "conversa" && operacao === "abrir") {
    return {
      method: "POST",
      url: "/api/v1/conversations/open-with-contact",
      caminhoDaEspecificacao: "/api/v1/conversations/open-with-contact",
      body: semVazios({
        contact_id: texto(p.contatoId),
        phone_number: texto(p.telefone),
        name: texto(p.nome),
        channel_session_id: texto(p.canalId),
      }),
    };
  }
  if (recurso === "mensagem" && operacao === "enviar") {
    const chave = texto(p.chaveDeIdempotencia);
    return {
      method: "POST",
      url: "/api/v1/messages",
      caminhoDaEspecificacao: "/api/v1/messages",
      body: { conversation_id: texto(p.conversaId), type: "text", body: texto(p.texto) },
      ...(chave ? { headers: { "Idempotency-Key": chave } } : {}),
    };
  }
  if (recurso === "negocio" && operacao === "atualizar") {
    const id = texto(p.negocioId);
    const valor = texto(p.valor);
    return {
      method: "PATCH",
      url: `/api/v1/leads/${encodeURIComponent(id)}`,
      caminhoDaEspecificacao: "/api/v1/leads/{id}",
      body: semVazios({
        title: texto(p.titulo),
        value_cents: valor ? centavos(valor) : undefined,
        tags: etiquetas(p.etiquetas).length ? etiquetas(p.etiquetas) : undefined,
        ...objetoExtra(p.camposExtras),
      }),
    };
  }
  if (recurso === "captacao" && operacao === "captar") {
    return {
      method: "POST",
      url: `/api/v1/webhooks/in/${encodeURIComponent(texto(p.tokenDoWebhook))}`,
      caminhoDaEspecificacao: "/api/v1/webhooks/in/{token}",
      body: semVazios({ name: texto(p.nome), phone: texto(p.telefone), email: texto(p.email), ...objetoExtra(p.camposExtras) }),
      semToken: true,
    };
  }
  throw new Error(`Operação desconhecida: ${recurso}.${operacao}`);
}
