/**
 * NAUTILUS: O RESUMO EM CIMA DO QUADRO DO FUNIL (Etapa 7 da repaginação).
 *
 * Contas feitas sobre os negócios que o quadro já carregou, sem consulta nova e
 * sem IA: quantos ainda estão na primeira etapa, quantos estão sem valor e
 * quantos estão parados. "Parado" é a mesma régua da tela Início
 * (`DIAS_PARA_PARADO`), para as duas telas nunca discordarem.
 */
import { DIAS_PARA_PARADO } from "./inicio";

interface NegocioDoResumo {
  id: string;
  stage_id: string;
  status: "open" | "won" | "lost";
  value_cents: number | null;
  recurring_value_cents?: number | null;
  stage_changed_at: string | null;
  last_activity_at: string | null;
}

interface EtapaDoResumo {
  id: string;
  name: string;
  position: number;
  is_won: boolean;
  is_lost: boolean;
}

export interface ResumoDoFunil {
  abertos: number;
  /** A primeira etapa, quando ela concentra mais da metade dos negócios abertos. */
  acumuloNaPrimeira: { etapa: string; total: number } | null;
  semValor: number;
  parados: number;
}

export function estaParado(n: NegocioDoResumo, agora: Date): boolean {
  if (n.status !== "open" || !n.stage_changed_at) return false;
  const corte = agora.getTime() - DIAS_PARA_PARADO * 86_400_000;
  const mudou = new Date(n.stage_changed_at).getTime();
  const mexeu = n.last_activity_at ? new Date(n.last_activity_at).getTime() : null;
  return mudou < corte && (mexeu === null || mexeu < corte);
}

export function resumoDoFunil(
  negocios: readonly NegocioDoResumo[],
  etapas: readonly EtapaDoResumo[],
  agora: Date,
): ResumoDoFunil {
  const abertos = negocios.filter((n) => n.status === "open");
  const primeira = [...etapas]
    .filter((e) => !e.is_won && !e.is_lost)
    .sort((a, b) => a.position - b.position)[0];
  const naPrimeira = primeira ? abertos.filter((n) => n.stage_id === primeira.id).length : 0;
  return {
    abertos: abertos.length,
    acumuloNaPrimeira:
      primeira && abertos.length > 0 && naPrimeira * 2 > abertos.length
        ? { etapa: primeira.name, total: naPrimeira }
        : null,
    semValor: abertos.filter((n) => !n.value_cents && !n.recurring_value_cents).length,
    parados: abertos.filter((n) => estaParado(n, agora)).length,
  };
}

/**
 * O MESMO resumo, a partir das contagens que o banco fez sobre o funil inteiro
 * (`fn_quadro_do_funil`, migration 9976). O quadro deixou de carregar o funil
 * todo (pagina por coluna), então contar sobre os negócios carregados mentiria;
 * a régua de "acúmulo na primeira etapa" é a de `resumoDoFunil`, aplicada às
 * contagens.
 */
export function resumoDoFunilDasContagens(
  contagens: {
    abertos: number;
    sem_valor: number;
    parados: number;
    abertos_por_etapa: Record<string, number>;
  },
  etapas: readonly EtapaDoResumo[],
): ResumoDoFunil {
  const primeira = [...etapas]
    .filter((e) => !e.is_won && !e.is_lost)
    .sort((a, b) => a.position - b.position)[0];
  const naPrimeira = primeira ? (contagens.abertos_por_etapa[primeira.id] ?? 0) : 0;
  return {
    abertos: contagens.abertos,
    acumuloNaPrimeira:
      primeira && contagens.abertos > 0 && naPrimeira * 2 > contagens.abertos
        ? { etapa: primeira.name, total: naPrimeira }
        : null,
    semValor: contagens.sem_valor,
    parados: contagens.parados,
  };
}
