/**
 * Audit log dedicado para tool calls MCP.
 *
 * Spec 11 §6: cada tool call gera 1 entrada em `api_audit_log` com
 * `action='mcp.tool_called'`, `actor_type='ai_agent'` (quando aplicavel),
 * `actor_api_token_id=<token>`, `resource_type='mcp_tool'`, `resource_id=<tool_name>`.
 *
 * Fire-and-forget: falha de write nunca bloqueia retorno da tool.
 */
import { anonymize } from "@/lib/ai/anonymize";
import { audit } from "@/lib/audit";
import type { McpContext } from "./types";

interface AuditMcpToolCallInput {
  ctx: McpContext;
  toolName: string;
  args: Record<string, unknown>;
  durationMs: number;
  success: boolean;
  errorMessage?: string;
  resultSummary?: string;
  /**
   * Tamanho, em bytes, do JSON devolvido ao modelo (`tamanhoDoResultado`). Só o
   * NÚMERO: é ele que custa token, e o conteúdo pode ter dado pessoal. Ausente =
   * a chamada não teve resposta a medir (erro, recusa) ou não deu para medir.
   */
  resultBytes?: number;
  /**
   * Vazio DECLARADO pela tool ("não achei"), quando o `success: false` é isso e
   * não erro técnico. A tool diz qual vazio foi (`motivo`).
   *
   * O painel conta a chamada como falha por `metadata->>'success' = 'false'`
   * (`fn_agent_tool_usage`, migration 0103) e não precisa saber mais nada para
   * parar de dizer "nenhuma falha". Estes dois campos são o que separa
   * "a busca não achou" de "a busca quebrou" no dado gravado; separar os dois na
   * TELA pede um contador novo naquela função — migration, trabalho do mantenedor.
   */
  desfecho?: "sem_resultado";
  motivo?: string;
  /**
   * O TERMO desta chamada, quando a tool declara um (`termoBuscado`). É o que
   * permite a leitura por termo (`fn_agent_tool_usage_por_termo`) contar "não
   * achei por termo" em vez de só "falhou por tool" (#484).
   *
   * Os argumentos de texto não viajam em `metadata.args` (`redactArgs` guarda
   * só a forma deles). Um campo próprio dá à leitura uma chave única,
   * independente da tool, e sobrevive a uma tool que redija os próprios args
   * (`redigirParaAuditoria`).
   */
  termo?: string;
}

const ARGS_REDACT_KEYS = new Set([
  "authorization",
  "api_key",
  "token",
  "password",
  "cpf",
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Até onde a forma dos argumentos é descrita; abaixo disso, só o tipo. */
const PROFUNDIDADE_DOS_ARGS = 3;

/**
 * Os argumentos como a auditoria os guarda: a FORMA, nunca o conteúdo.
 *
 * Nome, telefone, e-mail e texto de mensagem chegam aqui como argumento
 * (criar e atualizar contato, enviar mensagem, buscar), e a auditoria fica
 * anos sem que a anonimização a alcance (ela é só de acréscimo). Por isso a
 * regra é de permissão: passam número, booleano, `null` e string que é UUID
 * (quais registros, quais opções); qualquer outra string vira só o tamanho.
 * Listas e objetos seguem a mesma regra até `PROFUNDIDADE_DOS_ARGS` níveis.
 * As chaves de segredo seguem `[redacted]` em qualquer nível.
 */
function redigirValor(valor: unknown, nivel: number): unknown {
  if (valor === null || typeof valor === "number" || typeof valor === "boolean") return valor;
  if (typeof valor === "string") return UUID.test(valor) ? valor : `[texto: ${valor.length} caracteres]`;
  if (Array.isArray(valor)) {
    if (nivel >= PROFUNDIDADE_DOS_ARGS) return `[lista: ${valor.length} itens]`;
    return valor.map((v) => redigirValor(v, nivel + 1));
  }
  if (typeof valor === "object") {
    if (nivel >= PROFUNDIDADE_DOS_ARGS) return "[objeto]";
    return redigirObjeto(valor as Record<string, unknown>, nivel + 1);
  }
  return valor === undefined ? undefined : `[${typeof valor}]`;
}

function redigirObjeto(args: Record<string, unknown>, nivel: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    out[k] = ARGS_REDACT_KEYS.has(k.toLowerCase()) ? "[redacted]" : redigirValor(v, nivel);
  }
  return out;
}

function redactArgs(args: Record<string, unknown>): Record<string, unknown> {
  return redigirObjeto(args, 0);
}

/**
 * A mensagem de erro pode ecoar o valor recusado (validação que repete o
 * e-mail ou o telefone). Passa pelo mesmo filtro de e-mail, telefone e
 * documento que a ingestão de conversas usa, antes do corte.
 */
function redigirMensagem(texto: string): string {
  // O filtro da ingestão não pega o telefone no formato do canal (`+` e DDI);
  // é justamente o formato que a validação de contato ecoa.
  return anonymize(texto).anonymized.replace(/\+\d{8,15}\b/g, "[TELEFONE]");
}

export async function auditMcpToolCall(input: AuditMcpToolCallInput): Promise<void> {
  const { ctx, toolName, args, durationMs, success, errorMessage, resultSummary, resultBytes, desfecho, motivo, termo } =
    input;

  const metadata: Record<string, unknown> = {
    actor_type: ctx.actor.type,
    actor_id: ctx.actor.id,
    tool_name: toolName,
    args: redactArgs(args),
    duration_ms: durationMs,
    success,
  };

  if (resultSummary) metadata.result_summary = resultSummary.slice(0, 280);
  if (typeof resultBytes === "number" && Number.isFinite(resultBytes) && resultBytes >= 0) {
    metadata.result_bytes = Math.floor(resultBytes);
  }
  if (errorMessage) metadata.error = redigirMensagem(errorMessage).slice(0, 500);
  if (desfecho) metadata.desfecho = desfecho;
  if (motivo) metadata.motivo = motivo.slice(0, 200);
  // O termo, para a contagem "não achei POR TERMO" (`fn_agent_tool_usage_por_termo`).
  // Mesmo corte do motivo: é texto do cliente e o audit não guarda romance.
  if (termo) metadata.termo = termo.slice(0, 200);
  // O contato da conversa, quando o turno o injetou no ctx (hoje: ferramenta
  // de servidor MCP externo em turno de atendimento, #2147).
  if (ctx.contatoDoTurno) metadata.contact_id = ctx.contatoDoTurno;
  if (ctx.actor.type === "ai_agent" && ctx.actor.api_token_id) {
    metadata.actor_api_token_id = ctx.actor.api_token_id;
  }

  await audit({
    action: "mcp.tool_called",
    // Quem age via MCP é um TOKEN, nunca uma linha de auth.users: para um token
    // comum, ctx.actor.id é o id do próprio token (lib/mcp/auth.ts), e mandá-lo
    // como actorUserId estourava a FK api_audit_log_actor_user_id_fkey. O ator
    // já fica registrado em actorApiTokenId e em metadata.actor_id.
    // Nautilus 6.7: o token de USO é de uma pessoa (`ctx.pessoaDoToken`, id de
    // `auth.users` resolvido do vínculo em `lib/mcp/auth.ts`, e só o servidor
    // o preenche): a linha diz quem foi, e o token fica em actorApiTokenId.
    actorUserId: ctx.pessoaDoToken ?? null,
    actorApiTokenId: ctx.apiTokenId,
    organizationId: ctx.organizationId,
    resourceType: "mcp_tool",
    // `resource_id` é uuid no banco; o nome da tool ia aqui como texto e o
    // insert morria com "invalid input syntax for type uuid: crm_create_lead".
    // O nome já viaja em metadata.tool_name, que é jsonb.
    resourceId: null,
    requestId: ctx.requestId,
    metadata,
  });
}
