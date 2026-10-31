/**
 * NAUTILUS: O COPILOTO DA CONVERSA (Etapa 6 da repaginação, direção A).
 *
 * O Copiloto não inventa texto: ele mostra o que o agente de IA já grava a cada
 * turno em `lead_checkpoints` — o resumo acumulado (`rolling_summary`) e o
 * próximo passo (`next_action`) daquela conversa. São anotações que o agente
 * escreve para si mesmo, então trazem nomes de ferramenta (`crm_update_lead`) e
 * ids internos ("lead c955e8be"). Esta limpeza tira só isso, sem reescrever o
 * resto: o que aparece na tela é o que o agente anotou.
 */

/** Ferramenta do agente citada no texto: `crm_update_lead`, `ai_algo`. */
const FERRAMENTA = /\s*(?:com|usando|via|pela? ferramenta)?\s*`?\b(?:crm|ai|mcp|agenda|tool)_[a-z0-9_]+\b`?/gi;

/** Id interno entre parênteses ou solto: "(V4 COMPANY, lead c955e8be)", "lead c955e8be". */
const ID_DO_LEAD = /,?\s*lead [0-9a-f]{8}\b/gi;

export function limparAnotacaoDaIA(texto: string | null | undefined): string | null {
  if (!texto) return null;
  const limpo = texto
    .replace(ID_DO_LEAD, "")
    .replace(FERRAMENTA, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return limpo.length > 0 ? limpo : null;
}

export interface DadosDoCopiloto {
  /** O que aconteceu na conversa, na anotação mais recente do agente. */
  resumo: string | null;
  /** O próximo passo que o agente anotou. */
  proximo_passo: string | null;
  /** Quando o agente escreveu essa anotação. */
  anotado_em: string | null;
}

export function dadosDoCopiloto(
  linha: { rolling_summary: string | null; next_action: string | null; created_at: string } | null,
): DadosDoCopiloto {
  if (!linha) return { resumo: null, proximo_passo: null, anotado_em: null };
  return {
    resumo: limparAnotacaoDaIA(linha.rolling_summary),
    proximo_passo: limparAnotacaoDaIA(linha.next_action),
    anotado_em: linha.created_at,
  };
}
