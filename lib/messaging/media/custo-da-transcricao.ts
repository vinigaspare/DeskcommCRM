/**
 * O custo de uma transcrição por serviço quando a API não informa o custo.
 *
 * Os serviços `/v1/audio/transcriptions` cobram por minuto de áudio e quase
 * nunca devolvem o custo na resposta. Sem número, a linha de `llm_calls` ficava
 * com `cost_cents` nulo, a soma do mês (`fn_gasto_de_ia_do_mes`) a contava como
 * zero, e a transcrição nunca aproximava o teto de gasto da empresa.
 *
 * A estimativa é a duração do áudio vezes o preço por minuto publicado do
 * modelo. Modelo que esta tabela não conhece usa o preço do mais caro dela:
 * errar para mais aproxima o teto mais cedo; errar para menos o deixaria cego.
 * Sem duração conhecida, não há estimativa (`null`).
 */

/** Centavos de dólar por minuto de áudio, pelos preços publicados da OpenAI. */
export const PRECO_POR_MINUTO_CENTS: Readonly<Record<string, number>> = {
  "whisper-1": 0.6,
  "gpt-4o-transcribe": 0.6,
  "gpt-4o-mini-transcribe": 0.3,
};

/** O preço usado para o modelo que a tabela não conhece: o maior dela. */
export const PRECO_POR_MINUTO_DESCONHECIDO_CENTS = Math.max(...Object.values(PRECO_POR_MINUTO_CENTS));

/** `openai/whisper-1` (roteador) e `whisper-1` são o mesmo modelo. */
function semFamilia(modelo: string): string {
  const i = modelo.lastIndexOf("/");
  return (i >= 0 ? modelo.slice(i + 1) : modelo).trim().toLowerCase();
}

export function custoEstimadoDaTranscricaoCents(modelo: string, segundos: number | null): number | null {
  if (segundos === null || !Number.isFinite(segundos) || segundos < 0) return null;
  const preco = PRECO_POR_MINUTO_CENTS[semFamilia(modelo)] ?? PRECO_POR_MINUTO_DESCONHECIDO_CENTS;
  // Arredonda para cima em milésimos de centavo: a coluna é `numeric`.
  return Math.ceil((segundos / 60) * preco * 1000) / 1000;
}
