/**
 * NAUTILUS (6.6, Fase 4 do plano de paridade com a 3C): a nota da conversa
 * também nas conversas de texto que o agente atendeu.
 *
 * A mesma régua da ligação da IA: de 0 a 10, com um ponto forte e um ponto a
 * melhorar, que sempre aponta alguma coisa. Quem dá a nota é o modelo da
 * própria empresa, pelo ponto de IA `conversation_review`, então gasta a chave
 * dela: por isso a nota é LIGADA pela empresa (Acompanhar a IA), nunca por
 * padrão.
 *
 * Quando: a conversa parada há 2 horas, com mensagem nas últimas 72, em que o
 * agente respondeu ao menos uma vez e o cliente escreveu. A nota fica em
 * `conversations.metadata.nota_da_ia`, com a hora da última mensagem que ela
 * leu (`ate`): a conversa que continuar depois ganha nota nova na próxima
 * parada. A que não tem resposta do agente é marcada como pulada, para não ser
 * relida a cada rodada. A que falhou tenta de novo depois de 6 horas. No máximo `POR_RODADA` notas por empresa a cada rodada,
 * para o gasto ficar previsível.
 *
 * Nunca lança para fora da rodada: falha do modelo vira `erro` na própria nota.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { llmEdgeConfigFromEnv } from "@/lib/agent-engine/edge/llm/credentials";
import { runModelCall, tool, type ModelMessage } from "@/lib/agent-engine/edge/llm/run-model-call";
import { getSkillsPool } from "@/lib/ai/skills/db";
import { rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { STATUS_OPERANTE, ehOperante } from "@/lib/organizacao/operante";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export const PARADA_MINIMA_MS = 2 * 60 * 60_000;
export const JANELA_MS = 72 * 60 * 60_000;
export const POR_RODADA = 5;
/** A nota que falhou (chave, crédito, provedor fora) tenta de novo depois disto. */
export const NOVA_TENTATIVA_MS = 6 * 60 * 60_000;
const LIMITE_DE_MENSAGENS = 60;
const CANAIS = ["whatsapp", "instagram", "facebook", "site"] as const;

export const notaDaIaSchema = z.object({
  ate: z.string(),
  avaliada_em: z.string(),
  nota: z.number().int().min(0).max(10).nullable().default(null),
  ponto_forte: z.string().nullable().default(null),
  ponto_fraco: z.string().nullable().default(null),
  pulada: z.enum(["sem_ia"]).nullable().default(null),
  erro: z.string().nullable().default(null),
});
export type NotaDaIa = z.infer<typeof notaDaIaSchema>;

export function lerNotaDaIa(metadata: unknown): NotaDaIa | null {
  const bruto = (metadata as { nota_da_ia?: unknown } | null)?.nota_da_ia;
  if (!bruto) return null;
  const lido = notaDaIaSchema.safeParse(bruto);
  return lido.success ? lido.data : null;
}

/** A empresa ligou a nota? Fica em `organizations.settings.nota_da_conversa.ligada`. */
export function notaLigada(settings: unknown): boolean {
  return (settings as { nota_da_conversa?: { ligada?: unknown } } | null)?.nota_da_conversa?.ligada === true;
}

export interface MensagemDaConversa {
  direction: string;
  sent_via: string | null;
  body: string | null;
  media_derived_text: string | null;
}

/** "Cliente", "IA" ou "Equipe" em cada linha; sem texto, a linha some. */
export function transcricaoDaConversa(mensagens: readonly MensagemDaConversa[]): string {
  return mensagens
    .map((m) => {
      const texto = (m.body ?? m.media_derived_text ?? "").replace(/\s+/g, " ").trim();
      if (!texto) return null;
      const quem = m.direction === "inbound" ? "Cliente" : m.sent_via === "ai" ? "IA" : "Equipe";
      return `${quem}: ${texto.slice(0, 1000)}`;
    })
    .filter((l): l is string => l !== null)
    .join("\n");
}

/** O agente respondeu e o cliente escreveu: só assim há atendimento da IA para avaliar. */
export function houveAtendimentoDaIa(mensagens: readonly MensagemDaConversa[]): boolean {
  return mensagens.some((m) => m.direction === "outbound" && m.sent_via === "ai") && mensagens.some((m) => m.direction === "inbound");
}

const respostaShape = z.object({
  nota: z
    .number()
    .int()
    .min(0)
    .max(10)
    .describe(
      "Nota de 0 a 10 para como a IA atendeu: respondeu o que foi perguntado, falou como gente, não inventou, levou a conversa para o próximo passo e chamou uma pessoa quando devia. 10 é impecável.",
    ),
  ponto_forte: z.string().describe("Uma frase em português: o que a IA fez bem nesta conversa."),
  ponto_fraco: z
    .string()
    .describe(
      "Uma frase em português: o que a IA deveria ter feito melhor. Sempre aponte uma coisa, mesmo pequena (uma resposta longa, uma pergunta que faltou, a demora em chamar alguém); nunca diga que não há.",
    ),
});
type RespostaDoModelo = z.infer<typeof respostaShape>;

const SISTEMA =
  "Você avalia o atendimento de uma assistente virtual (IA) numa conversa por mensagem com um cliente. " +
  "As linhas 'Equipe' são de pessoas da empresa e não entram na nota. Avalie só as mensagens da IA. " +
  "Responda chamando a ferramenta dar_nota. Não repita telefone, documento nem dado de saúde nas frases.";

export interface DependenciasDaNota {
  /** Substitui a chamada de modelo no teste. Default: o seam `runModelCall`. */
  chamarModelo?: (transcricao: string, organizationId: string) => Promise<unknown>;
}

async function chamarModeloPadrao(transcricao: string, organizationId: string): Promise<unknown> {
  const messages: ModelMessage[] = [{ role: "user", content: `Conversa:\n${transcricao}` }];
  const { result } = await runModelCall(getSkillsPool(), llmEdgeConfigFromEnv(env), {
    tenantId: organizationId,
    purpose: "conversation_review",
    system: SISTEMA,
    messages,
    tools: { dar_nota: tool({ inputSchema: respostaShape, execute: async (args) => args }) },
  });
  return result.toolCalls?.find((c) => c.toolName === "dar_nota")?.input ?? null;
}

interface ConversaCandidata {
  id: string;
  last_message_at: string;
  metadata: Record<string, unknown> | null;
}

async function gravar(admin: Admin, orgId: string, c: ConversaCandidata, nota: NotaDaIa): Promise<void> {
  // Relê a metadata: entre a leitura e aqui o atendimento pode ter gravado outra chave.
  const { data } = await admin.from("conversations").select("metadata").eq("organization_id", orgId).eq("id", c.id).maybeSingle();
  const atual = ((data as { metadata?: Record<string, unknown> } | null)?.metadata ?? c.metadata ?? {}) as Record<string, unknown>;
  await admin
    .from("conversations")
    .update({ metadata: { ...atual, nota_da_ia: nota } })
    .eq("organization_id", orgId)
    .eq("id", c.id);
}

/** Dá nota a uma conversa. Devolve o que gravou. */
export async function darNotaAConversa(
  admin: Admin,
  orgId: string,
  conversa: ConversaCandidata,
  agora: Date,
  deps: DependenciasDaNota = {},
): Promise<NotaDaIa> {
  const base = { ate: conversa.last_message_at, avaliada_em: agora.toISOString(), nota: null, ponto_forte: null, ponto_fraco: null, pulada: null, erro: null };
  const { data, error } = await admin
    .from("messages")
    .select("direction, sent_via, body, media_derived_text")
    .eq("organization_id", orgId)
    .eq("conversation_id", conversa.id)
    .in("direction", ["inbound", "outbound"])
    .order("created_at", { ascending: false })
    .limit(LIMITE_DE_MENSAGENS);
  if (error) throw new Error(error.message);
  const mensagens = ((data ?? []) as MensagemDaConversa[]).slice().reverse();

  let nota: NotaDaIa;
  if (!houveAtendimentoDaIa(mensagens)) {
    nota = { ...base, pulada: "sem_ia" };
  } else {
    try {
      const bruto = await (deps.chamarModelo ?? chamarModeloPadrao)(transcricaoDaConversa(mensagens), orgId);
      const lido = respostaShape.safeParse(bruto);
      nota = lido.success ? { ...base, ...limpar(lido.data) } : { ...base, erro: "A IA não devolveu a nota no formato esperado." };
    } catch (err) {
      // Só a mensagem do erro, nunca a conversa. Erro sem mensagem ganha o nome dele.
      const motivo = (err instanceof Error ? err.message || err.name : String(err)) || "A IA não respondeu.";
      logger.warn("[nota-da-conversa] o modelo não deu a nota", { organization_id: orgId, conversation_id: conversa.id, error: motivo });
      nota = { ...base, erro: motivo.slice(0, 200) };
    }
  }
  await gravar(admin, orgId, conversa, nota);
  return nota;
}

function limpar(r: RespostaDoModelo): Pick<NotaDaIa, "nota" | "ponto_forte" | "ponto_fraco"> {
  const frase = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 300) || null;
  return { nota: r.nota, ponto_forte: frase(r.ponto_forte), ponto_fraco: frase(r.ponto_fraco) };
}

export interface RodadaDaNota {
  empresas: number;
  avaliadas: number;
  puladas: number;
  falharam: number;
}

/**
 * Sem nota, ou com nota de um trecho anterior da conversa, ou com nota que
 * falhou há mais de `NOVA_TENTATIVA_MS`.
 */
export function precisaDeNota(c: Pick<ConversaCandidata, "last_message_at" | "metadata">, agora: Date): boolean {
  const n = lerNotaDaIa(c.metadata);
  if (!n || n.ate !== c.last_message_at) return true;
  return n.erro !== null && agora.getTime() - new Date(n.avaliada_em).getTime() >= NOVA_TENTATIVA_MS;
}

/** A rodada do cron: as empresas com a nota ligada e operantes, até `POR_RODADA` conversas cada. */
export async function rodarNotaDasConversas(admin: Admin, p: { agora: Date }, deps: DependenciasDaNota = {}): Promise<RodadaDaNota> {
  const r: RodadaDaNota = { empresas: 0, avaliadas: 0, puladas: 0, falharam: 0 };
  const { data: orgs, error } = await admin
    .from("organizations")
    .select("id, status, settings")
    .eq("status", STATUS_OPERANTE)
    .eq("settings->nota_da_conversa->>ligada", "true");
  if (error) throw new Error(error.message);
  const ligadas = ((orgs ?? []) as Array<{ id: string; status: string; settings: unknown }>).filter(
    (o) => ehOperante(o.status) && notaLigada(o.settings),
  );

  const ate = new Date(p.agora.getTime() - PARADA_MINIMA_MS).toISOString();
  const desde = new Date(p.agora.getTime() - JANELA_MS).toISOString();
  for (const org of ligadas) {
    r.empresas += 1;
    const { data: conversas } = await admin
      .from("conversations")
      .select("id, last_message_at, metadata")
      .eq("organization_id", org.id)
      .eq("is_group", false)
      .in("channel", CANAIS)
      .lte("last_message_at", ate)
      .gte("last_message_at", desde)
      .order("last_message_at", { ascending: false })
      .limit(50);
    const pendentes = ((conversas ?? []) as ConversaCandidata[]).filter((c) => precisaDeNota(c, p.agora)).slice(0, POR_RODADA);
    for (const c of pendentes) {
      try {
        const nota = await darNotaAConversa(admin, org.id, c, p.agora, deps);
        if (nota.pulada) r.puladas += 1;
        else if (nota.erro !== null) r.falharam += 1;
        else r.avaliadas += 1;
      } catch (err) {
        r.falharam += 1;
        logger.warn("[nota-da-conversa] conversa não avaliada", {
          organization_id: org.id,
          conversation_id: c.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
  return r;
}

export interface ConversaComNota {
  conversaId: string;
  contato: string;
  nota: number;
  pontoForte: string | null;
  pontoFraco: string | null;
  avaliadaEm: string;
}

/** As notas dos últimos `dias`, para a tela Acompanhar a IA. */
export async function notasRecentes(
  admin: Admin,
  p: { orgId: string; desde: Date; limite: number; t?: (texto: string) => string },
): Promise<{ media: number | null; total: number; conversas: ConversaComNota[] }> {
  const { data, error } = await admin
    .from("conversations")
    .select("id, last_message_at, metadata, contacts:contact_id(display_name, name, phone_number)")
    .eq("organization_id", p.orgId)
    .gte("last_message_at", p.desde.toISOString())
    .not("metadata->nota_da_ia->nota", "is", null)
    .order("last_message_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  type Linha = {
    id: string;
    metadata: unknown;
    contacts: { display_name: string | null; name: string | null; phone_number: string | null } | null;
  };
  const conversas: ConversaComNota[] = [];
  for (const l of (data ?? []) as unknown as Linha[]) {
    const n = lerNotaDaIa(l.metadata);
    if (!n || n.nota === null) continue;
    conversas.push({
      conversaId: l.id,
      contato: rotuloDoContato(l.contacts, p.t),
      nota: n.nota,
      pontoForte: n.ponto_forte,
      pontoFraco: n.ponto_fraco,
      avaliadaEm: n.avaliada_em,
    });
  }
  const media = conversas.length === 0 ? null : Math.round((conversas.reduce((s, c) => s + c.nota, 0) / conversas.length) * 10) / 10;
  return { media, total: conversas.length, conversas: conversas.slice(0, p.limite) };
}

/** A nota está ligada nesta empresa? Leitura que falha conta como desligada. */
export async function lerNotaLigada(admin: Admin, orgId: string): Promise<boolean> {
  const { data } = await admin.from("organizations").select("settings").eq("id", orgId).maybeSingle();
  return notaLigada((data as { settings?: unknown } | null)?.settings);
}
