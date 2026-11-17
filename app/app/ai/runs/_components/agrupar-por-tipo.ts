/**
 * O agrupamento das execuções por tipo (o `purpose` da chamada).
 *
 * É arrumação do que a rota `/api/v1/ai/runs` já devolveu: nenhuma soma aqui
 * fala do mês nem do período, só das linhas que estão na tela. A ordem dos
 * grupos é a da primeira aparição, e a lista já vem da mais recente para a mais
 * antiga, então o tipo que rodou por último fica em cima.
 */
export interface Execucao {
  id: string;
  purpose: string;
  pontoRotulo: string;
  provider: string;
  provedorRotulo: string;
  model: string;
  status: string;
  error_code: string | null;
  error_message: string | null;
  http_status: number | null;
  consequencia: string | null;
  oQueFazer: string | null;
  porQueEsteModelo: string | null;
  input_tokens: number;
  output_tokens: number;
  cost_cents: number | null;
  latency_ms: number | null;
  created_at: string;
}

export interface GrupoDeExecucoes {
  purpose: string;
  /** O rótulo do ponto, em português: a tela traduz. */
  rotulo: string;
  itens: Execucao[];
  falhas: number;
  /** Soma do custo conhecido das linhas do grupo. Custo nulo não entra. */
  custoCents: number;
}

export function agruparPorTipo(execucoes: readonly Execucao[]): GrupoDeExecucoes[] {
  const grupos = new Map<string, GrupoDeExecucoes>();
  for (const e of execucoes) {
    let g = grupos.get(e.purpose);
    if (!g) {
      g = { purpose: e.purpose, rotulo: e.pontoRotulo, itens: [], falhas: 0, custoCents: 0 };
      grupos.set(e.purpose, g);
    }
    g.itens.push(e);
    if (e.status === "erro") g.falhas += 1;
    g.custoCents += e.cost_cents ?? 0;
  }
  return [...grupos.values()];
}
