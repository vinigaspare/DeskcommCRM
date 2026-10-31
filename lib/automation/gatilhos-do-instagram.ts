/**
 * NAUTILUS: OS GATILHOS DO INSTAGRAM NAS AUTOMAÇÕES (Fase 3 do plano).
 *
 * Dois gatilhos, emitidos por `lib/channels/instagram/entrada.ts`:
 * - `instagram.comment_received`: alguém comentou num post ou reel da conta.
 *   Filtra por post (lista vazia = qualquer post) e por palavra.
 * - `instagram.dm_received`: alguém mandou DM. Filtra por palavra e pela
 *   origem (qualquer DM, resposta a story ou menção em story).
 * - `instagram.button_clicked` (9916): alguém tocou num botão "continuar
 *   fluxo" de uma DM da automação. Filtra pela regra e pelo botão: é assim que
 *   o fluxo segue pelo caminho daquele botão, mesmo depois do fim da execução.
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
export const GATILHO_DE_BOTAO = "instagram.button_clicked" as const;
export const GATILHOS_DO_INSTAGRAM = [GATILHO_DE_COMENTARIO, GATILHO_DE_DM, GATILHO_DE_BOTAO] as const;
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

export const configDoBotaoSchema = z.object({
  /** A automação que mandou a DM com o botão. */
  regra_id: z.string().uuid(),
  /** O id do botão dentro da ação (gerado pela tela). */
  botao_id: z.string().regex(/^[a-z0-9]{1,12}$/),
  uma_vez_por_contato: z.boolean().optional(),
});

/** Prefixo do payload do botão "continuar fluxo": `nautilus:b:<regra>:<botão>`. */
export const PREFIXO_DO_BOTAO = "nautilus:b:";

export function payloadDoBotao(regraId: string, botaoId: string): string {
  return `${PREFIXO_DO_BOTAO}${regraId}:${botaoId}`;
}

export function lerPayloadDoBotao(payload: string): { regraId: string; botaoId: string } | null {
  if (!payload.startsWith(PREFIXO_DO_BOTAO)) return null;
  const [regraId, botaoId] = payload.slice(PREFIXO_DO_BOTAO.length).split(":");
  if (!regraId || !botaoId) return null;
  if (!z.string().uuid().safeParse(regraId).success || !/^[a-z0-9]{1,12}$/.test(botaoId)) return null;
  return { regraId, botaoId };
}

const botaoDaDmSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{1,12}$/),
  titulo: z.string().trim().min(1).max(20),
  tipo: z.enum(["link", "fluxo"]),
  url: z.string().url().regex(/^https:\/\//).optional(),
});

/** A ação "Mandar DM no Instagram": texto, imagem opcional e até 3 botões. */
export const configDaDmDoInstagramSchema = z
  .object({
    mensagem: z.string().trim().min(1).max(1000),
    imagem_url: z.string().url().regex(/^https:\/\//).optional(),
    botoes: z.array(botaoDaDmSchema).max(3).optional(),
  })
  .superRefine((config, ctx) => {
    const botoes = config.botoes ?? [];
    // Limite da Meta: texto com botão vai até 640 caracteres.
    if (botoes.length > 0 && config.mensagem.length > 640) {
      ctx.addIssue({ code: "custom", path: ["mensagem"], message: "Com botão, o texto vai até 640 caracteres." });
    }
    botoes.forEach((b, i) => {
      if (b.tipo === "link" && !b.url) {
        ctx.addIssue({ code: "custom", path: ["botoes", i, "url"], message: "O botão de link precisa do endereço (https)." });
      }
    });
    if (new Set(botoes.map((b) => b.id)).size !== botoes.length) {
      ctx.addIssue({ code: "custom", path: ["botoes"], message: "Dois botões com o mesmo id." });
    }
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
  const schema =
    regra.trigger_event === GATILHO_DE_COMENTARIO
      ? configDoComentarioSchema
      : regra.trigger_event === GATILHO_DE_BOTAO
        ? configDoBotaoSchema
        : configDaDmSchema;
  const lido = schema.safeParse(regra.trigger_config ?? {});
  if (!lido.success) {
    ctx.addIssue({
      code: "custom",
      path: ["trigger_config"],
      message:
        regra.trigger_event === GATILHO_DE_BOTAO
          ? "Escolha a automação e o botão que continuam este fluxo."
          : "Revise o gatilho do Instagram: posts, palavras ou origem inválidos.",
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
  if (evento === GATILHO_DE_BOTAO) {
    const botao = configDoBotaoSchema.safeParse(config ?? {});
    if (!botao.success) return false;
    return payload.regra_id === botao.data.regra_id && payload.botao_id === botao.data.botao_id;
  }
  const lido = configDaDmSchema.safeParse(config ?? {});
  if (!lido.success) return false;
  const origem = lido.data.origem ?? "qualquer";
  if (origem !== "qualquer" && payload.origem !== origem) return false;
  return casaAlgumaPalavra(texto, lido.data.palavras);
}
