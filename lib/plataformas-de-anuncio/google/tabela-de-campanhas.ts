/**
 * A tabela de campanhas do Google Ads (Nautilus 6.9), irmã da de Meta Ads em
 * `../meta/tabela-de-campanhas.ts`.
 *
 * Pura e sem rede: recebe o que `lerCampanhas` leu e devolve as linhas que a
 * tela mostra. As razões são calculadas aqui, e a regra é a mesma da Meta:
 * divisão por zero vira `null` (a tela escreve "—"), nunca 0. Campanha que não
 * teve impressão não tem CTR; dizer "0,00%" seria afirmar uma medição que não
 * houve.
 */
import type { CampanhaGoogle } from "./api-google-ads";

export interface LinhaDeCampanhaGoogle {
  id: string;
  nome: string;
  status: string;
  tipo: string;
  impressoes: number;
  cliques: number;
  /** Cliques ÷ impressões, em %. */
  ctr: number | null;
  /** Custo ÷ cliques, na moeda da conta. */
  cpcMedio: number | null;
  custo: number;
  conversoes: number;
  custoPorConversao: number | null;
  valorDasConversoes: number;
}

export interface TabelaDeCampanhasGoogle {
  linhas: LinhaDeCampanhaGoogle[];
  totais: Omit<LinhaDeCampanhaGoogle, "id" | "nome" | "status" | "tipo">;
  /** A moeda da conta, quando o Google a disse. */
  moeda: string | null;
}

const razao = (numerador: number, denominador: number, fator = 1): number | null =>
  denominador > 0 ? Math.round((numerador / denominador) * fator * 100) / 100 : null;

function derivar<T extends { impressoes: number; cliques: number; custo: number; conversoes: number }>(l: T) {
  return {
    ctr: razao(l.cliques, l.impressoes, 100),
    cpcMedio: razao(l.custo, l.cliques),
    custoPorConversao: razao(l.custo, l.conversoes),
  };
}

/** Ordem: quem gastou mais primeiro, e o nome desempata, para a ordem não mudar entre leituras. */
export function montarTabelaDeCampanhasGoogle(campanhas: readonly CampanhaGoogle[]): TabelaDeCampanhasGoogle {
  const linhas = campanhas
    .map((c) => ({
      id: c.id,
      nome: c.nome || c.id,
      status: c.status,
      tipo: c.tipo,
      impressoes: c.impressoes,
      cliques: c.cliques,
      custo: c.custo,
      conversoes: c.conversoes,
      valorDasConversoes: c.valorDasConversoes,
      ...derivar(c),
    }))
    .sort((a, b) => b.custo - a.custo || a.nome.localeCompare(b.nome, "pt-BR"));

  const soma = (campo: "impressoes" | "cliques" | "custo" | "conversoes" | "valorDasConversoes") =>
    Math.round(linhas.reduce((t, l) => t + l[campo], 0) * 100) / 100;
  const base = {
    impressoes: soma("impressoes"),
    cliques: soma("cliques"),
    custo: soma("custo"),
    conversoes: soma("conversoes"),
    valorDasConversoes: soma("valorDasConversoes"),
  };

  return {
    linhas,
    totais: { ...base, ...derivar(base) },
    moeda: campanhas.find((c) => c.moeda)?.moeda ?? null,
  };
}
