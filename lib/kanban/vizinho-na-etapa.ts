import type { Lead } from "@/lib/types/leads";
import { midpoint } from "./fractional-indexing";

/** O que a conta precisa de um card: identidade e posição na etapa. */
type CardNaEtapa = Pick<Lead, "id" | "position_in_stage">;

/**
 * O vizinho de baixo do card solto, contado na etapa INTEIRA (sem o filtro da
 * página).
 *
 * O quadro monta o `before`/`after` a partir da lista VISÍVEL — é ela que o
 * operador vê e é dela que sai o card em que ele soltou. Mas a etapa inteira é
 * maior que a visível assim que um filtro liga, e `midpoint` só continua
 * produzindo uma posição que ninguém tem se os dois vizinhos forem os
 * vizinhos REAIS: com o de baixo tirado de lista filtrada, soltar no fim dá
 * `último + 1000`, que é a posição nascida do card que o filtro escondeu, e a
 * média entre dois visíveis cai em cima do escondido do meio (issue #2545).
 *
 * Sem filtro a etapa inteira e a lista visível coincidem, e o resultado é o
 * mesmo `after` de antes.
 *
 * - `acima` nulo (solto no topo): o primeiro card da etapa inteira.
 * - Card escondido EMPATADO com o de cima (empate já gravado no banco): é
 *   pulado, senão o `midpoint` daria NaN. Empate entre dois VISÍVEIS fica como
 *   hoje (cancela).
 * - Sem o cache do quadro, ou com o de cima fora dele: o `after` visível.
 *
 * Ordena uma CÓPIA (`filter` já devolve array novo): a lista do cache é
 * compartilhada por todo o quadro e reordená-la aqui embaralharia a coluna na
 * hora do arrasto.
 */
export function proximoNaEtapaInteira<C extends CardNaEtapa>(
  acima: C | null,
  abaixoVisivel: C | null,
  etapaInteira: readonly C[] | null,
  arrastadoId: string,
): C | null {
  if (!etapaInteira) return abaixoVisivel;
  const todos = etapaInteira
    .filter((l) => l.id !== arrastadoId)
    .sort((a, b) => a.position_in_stage - b.position_in_stage);
  if (!acima) return todos[0] ?? null;
  const i = todos.findIndex((l) => l.id === acima.id);
  if (i < 0) return abaixoVisivel;
  const empatado = (l: C) => l.position_in_stage === acima.position_in_stage;
  return todos.slice(i + 1).find((l) => l.id === abaixoVisivel?.id || !empatado(l)) ?? null;
}

/**
 * A posição de quem entra no FIM da etapa sem ter sido solto em lugar nenhum (o
 * "Mover para…" do menu do card). Pela etapa INTEIRA, pela mesma razão da #2545:
 * o último visível não é o último da etapa quando há filtro.
 */
export function posicaoNoFimDaEtapa(etapa: readonly CardNaEtapa[], leadId: string): number {
  const ultima = etapa.reduce<number | null>(
    (max, l) => (l.id === leadId || (max !== null && max >= l.position_in_stage) ? max : l.position_in_stage),
    null,
  );
  return midpoint(ultima, null);
}

/**
 * O VIZINHO DE BAIXO COM O QUADRO PAGINADO (migration 9976).
 *
 * O quadro vem por coluna, uma página por vez: o cache não tem mais a etapa
 * inteira, e `proximoNaEtapaInteira` não teria onde procurar o card escondido
 * pelo filtro ou que ainda não foi carregado. Quem sabe é o banco: cada card
 * vem com `posicao_seguinte` (a posição do próximo card da etapa INTEIRA, sem
 * filtro e com qualquer status) e cada coluna com a `primeira_posicao` dela.
 *
 * Devolve a posição de BAIXO para o `midpoint`:
 * - solto no topo (`acima` nulo): a primeira posição da etapa inteira;
 * - solto abaixo de um card: o próximo da etapa inteira depois dele.
 * Nos dois casos o vizinho visível também entra, e vence quando é menor: o
 * cache pode ter um card que acabou de ser solto ali e que o `posicao_seguinte`
 * (lido antes) ainda não conhece. Empate entre dois VISÍVEIS continua como era
 * (o `midpoint` dá NaN e o arrasto é cancelado). Sem os números do banco (uma
 * resposta antiga), o resultado é o do vizinho visível.
 */
export function posicaoDeBaixoNaEtapa(
  acima: (CardNaEtapa & { posicao_seguinte?: number | null }) | null,
  abaixoVisivel: CardNaEtapa | null,
  primeiraDaEtapa: number | null | undefined,
): number | null {
  const candidatos: number[] = [];
  if (abaixoVisivel) candidatos.push(abaixoVisivel.position_in_stage);
  if (!acima) {
    if (typeof primeiraDaEtapa === "number") candidatos.push(primeiraDaEtapa);
  } else if (
    typeof acima.posicao_seguinte === "number" &&
    acima.posicao_seguinte > acima.position_in_stage
  ) {
    candidatos.push(acima.posicao_seguinte);
  }
  return candidatos.length === 0 ? null : Math.min(...candidatos);
}

/**
 * O FIM DA ETAPA com o quadro paginado: depois do último card da etapa INTEIRA
 * (`ultima_posicao`, do banco) e de qualquer card já carregado nela — o maior
 * dos dois, para um card recém-solto no fim da página também contar.
 */
export function posicaoNoFimDaEtapaPaginada(
  ultimaDaEtapa: number | null | undefined,
  carregados: readonly CardNaEtapa[],
  leadId: string,
): number {
  const daPagina = carregados.filter((l) => l.id !== leadId).map((l) => l.position_in_stage);
  const todas = typeof ultimaDaEtapa === "number" ? [...daPagina, ultimaDaEtapa] : daPagina;
  return midpoint(todas.length === 0 ? null : Math.max(...todas), null);
}
