/**
 * NAUTILUS (6.6): o resumo de uma ligação da IA, para a ficha do negócio.
 *
 * A transcrição inteira fica em `voice_calls.transcript`; a ficha recebe duas
 * ou três frases e o resultado. Quem resume é um modelo de texto barato da
 * OpenAI, com a MESMA chave que pagou a ligação: a transcrição não sai para um
 * fornecedor que ainda não a tinha.
 *
 * Falhar aqui não derruba nada: sem resumo, a ficha mostra o resultado que a IA
 * registrou na ligação e a transcrição continua na tela de Chamadas.
 */
import { generateText } from "ai";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createDefaultRegistry } from "@/lib/agent-engine/edge/llm/providers";
import { costCents } from "@/lib/agent-engine/edge/llm/pricing";
import { registrarChamadaDeIa } from "@/lib/ai/usage/registrar-chamada";

import { RESULTADOS_DA_IA, ROTULO_DO_MOTIVO, type MotivoDaLigacao, type ResultadoDaIa } from "./missao";

export const MODELO_DO_RESUMO = "gpt-5.4-mini";
export const PURPOSE_DO_RESUMO = "voz_resumo";

export interface TurnoDaLigacao {
  speaker: string;
  text: string;
}

const respostaSchema = z.object({
  resumo: z.string().trim().min(1).max(600),
  resultado: z.enum(RESULTADOS_DA_IA),
});
export type ResumoDaLigacao = z.infer<typeof respostaSchema>;

export function transcricaoEmTexto(turnos: readonly TurnoDaLigacao[]): string {
  return turnos
    .filter((t) => t.text.trim() !== "")
    .map((t) => `${t.speaker === "agent" ? "IA" : "Pessoa"}: ${t.text.trim()}`)
    .join("\n");
}

export function promptDoResumo(motivo: MotivoDaLigacao, transcricao: string): string {
  return [
    `Esta é a transcrição de uma ligação feita por uma assistente virtual. Motivo: ${ROTULO_DO_MOTIVO[motivo]}.`,
    "Responda só com um JSON, sem texto em volta, no formato",
    '{"resumo": "duas ou três frases em português para a equipe de vendas", "resultado": "um destes valores"}',
    `Valores de resultado: ${RESULTADOS_DA_IA.join(", ")}.`,
    "No resumo, diga o que a pessoa respondeu e o que ela pediu. Não invente nada que não esteja na transcrição. Não repita telefone nem documento.",
    "",
    transcricao,
  ].join("\n");
}

/** O texto do modelo pode vir com cerca de código ou frase em volta. */
export function lerRespostaDoResumo(texto: string): ResumoDaLigacao | null {
  const inicio = texto.indexOf("{");
  const fim = texto.lastIndexOf("}");
  if (inicio < 0 || fim <= inicio) return null;
  try {
    const lido = respostaSchema.safeParse(JSON.parse(texto.slice(inicio, fim + 1)));
    return lido.success ? lido.data : null;
  } catch {
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export async function resumirLigacao(
  admin: Admin,
  entrada: {
    organizationId: string;
    agentId: string | null;
    contactId: string | null;
    apiKey: string;
    motivo: MotivoDaLigacao;
    turnos: readonly TurnoDaLigacao[];
  },
): Promise<{ resumo: string; resultado: ResultadoDaIa } | null> {
  const transcricao = transcricaoEmTexto(entrada.turnos);
  if (transcricao === "" || !entrada.apiKey) return null;
  const inicio = Date.now();
  try {
    const fabrica = createDefaultRegistry().openai;
    if (!fabrica) return null;
    const modelo = fabrica(entrada.apiKey, MODELO_DO_RESUMO);
    const r = await generateText({ model: modelo, prompt: promptDoResumo(entrada.motivo, transcricao) });
    const inputTokens = r.usage?.inputTokens ?? 0;
    const outputTokens = r.usage?.outputTokens ?? 0;
    await registrarChamadaDeIa(admin, {
      organization_id: entrada.organizationId,
      agent_id: entrada.agentId,
      contact_id: entrada.contactId,
      purpose: PURPOSE_DO_RESUMO,
      provider: "openai",
      model: MODELO_DO_RESUMO,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cost_cents: costCents(MODELO_DO_RESUMO, { inputTokens, outputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 }),
      latency_ms: Date.now() - inicio,
    });
    return lerRespostaDoResumo(r.text);
  } catch (err) {
    await registrarChamadaDeIa(admin, {
      organization_id: entrada.organizationId,
      agent_id: entrada.agentId,
      contact_id: entrada.contactId,
      purpose: PURPOSE_DO_RESUMO,
      provider: "openai",
      model: MODELO_DO_RESUMO,
      input_tokens: 0,
      output_tokens: 0,
      cost_cents: null,
      latency_ms: Date.now() - inicio,
      erro: { message: err instanceof Error ? err.message : String(err) },
    });
    return null;
  }
}
