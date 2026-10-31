/**
 * NAUTILUS: OS GATILHOS DO INSTAGRAM NAS AUTOMAÇÕES (Fase 3 do plano).
 *
 * Dois gatilhos, emitidos por `lib/channels/instagram/entrada.ts`:
 * - `instagram.comment_received`: alguém comentou num post ou reel da conta.
 *   Filtra por post (lista vazia = qualquer post) e por palavra.
 * - `instagram.dm_received`: alguém mandou DM. Filtra por palavra e pela
 *   origem (qualquer DM, resposta a story ou menção em story).
 *
 * O casamento é por PALAVRA INTEIRA, depois da mesma normalização do
 * "contém" das condições (caixa, acento e pontuação). Lição do Motor de DM: lá
 * o casamento era por pedaço de texto, e a palavra "tempo" sem post escolhido
 * disparou em comentário que só continha "contratempo". Uma palavra-chave com
 * espaço ("quero o guia") casa a sequência inteira, também nas bordas de palavra.
 */
import { z } from "zod";

import { normalizarParaContains } from "./conditions";

export const GATILHO_DE_COMENTARIO = "instagram.comment_received" as const;
export const GATILHO_DE_DM = "instagram.dm_received" as const;
export const GATILHOS_DO_INSTAGRAM = [GATILHO_DE_COMENTARIO, GATILHO_DE_DM] as const;
export type GatilhoDoInstagram = (typeof GATILHOS_DO_INSTAGRAM)[number];

export const ORIGENS_DA_DM = ["qualquer", "resposta_story", "mencao_story"] as const;
export type OrigemDaDm = (typeof ORIGENS_DA_DM)[number];

const palavrasSchema = z.array(z.string().trim().min(1).max(60)).max(20);

export const configDoComentarioSchema = z.object({
  /** Posts escolhidos (id da mídia). Vazio ou ausente = qualquer post. */
  media_ids: z.array(z.string().regex(/^\d{5,30}$/)).max(20).optional(),
  /** Palavras que o comentário precisa ter (qualquer uma). Vazio = qualquer comentário. */
  palavras: palavrasSchema.optional(),
  uma_vez_por_contato: z.boolean().optional(),
});

export const configDaDmSchema = z.object({
  palavras: palavrasSchema.optional(),
  origem: z.enum(ORIGENS_DA_DM).optional(),
  uma_vez_por_contato: z.boolean().optional(),
});

export function ehGatilhoDoInstagram(evento: string | null | undefined): evento is GatilhoDoInstagram {
  return (GATILHOS_DO_INSTAGRAM as readonly string[]).includes(evento ?? "");
}

/** Recusa na porta o que o motor não saberia ler (mesma doutrina dos outros gatilhos). */
export function exigirConfigDosGatilhosDoInstagram(
  regra: { trigger_event?: string; trigger_config?: Record<string, unknown> },
  ctx: z.RefinementCtx,
): void {
  if (!ehGatilhoDoInstagram(regra.trigger_event)) return;
  const schema = regra.trigger_event === GATILHO_DE_COMENTARIO ? configDoComentarioSchema : configDaDmSchema;
  const lido = schema.safeParse(regra.trigger_config ?? {});
  if (!lido.success) {
    ctx.addIssue({
      code: "custom",
      path: ["trigger_config"],
      message: "Revise o gatilho do Instagram: posts, palavras ou origem inválidos.",
    });
  }
}

/** Palavra inteira: o texto normalizado contém a palavra entre bordas (início, fim ou espaço). */
export function temPalavra(texto: string, palavra: string): boolean {
  const alvo = normalizarParaContains(palavra);
  if (!alvo) return false;
  return ` ${normalizarParaContains(texto)} `.includes(` ${alvo} `);
}

export function casaAlgumaPalavra(texto: string, palavras: readonly string[] | undefined): boolean {
  const lista = (palavras ?? []).filter((p) => normalizarParaContains(p));
  if (lista.length === 0) return true;
  return lista.some((p) => temPalavra(texto, p));
}

/**
 * O evento casa com a regra? Chamado pelo motor depois do recorte por
 * `trigger_event`. Config ilegível NÃO casa: a regra não dispara para todo
 * mundo por causa de um campo torto.
 */
export function eventoCasaComGatilhoDoInstagram(
  evento: string,
  config: Record<string, unknown> | null | undefined,
  payload: Record<string, unknown>,
): boolean {
  if (!ehGatilhoDoInstagram(evento)) return true;
  const texto = typeof payload.text === "string" ? payload.text : "";
  if (evento === GATILHO_DE_COMENTARIO) {
    const lido = configDoComentarioSchema.safeParse(config ?? {});
    if (!lido.success) return false;
    const posts = lido.data.media_ids ?? [];
    if (posts.length > 0 && !posts.includes(String(payload.media_id ?? ""))) return false;
    return casaAlgumaPalavra(texto, lido.data.palavras);
  }
  const lido = configDaDmSchema.safeParse(config ?? {});
  if (!lido.success) return false;
  const origem = lido.data.origem ?? "qualquer";
  if (origem !== "qualquer" && payload.origem !== origem) return false;
  return casaAlgumaPalavra(texto, lido.data.palavras);
}
