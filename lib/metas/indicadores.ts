/**
 * Os indicadores que `crm_metas.indicador` aceita (CHECK `crm_metas_indicador_conhecido`).
 *
 * - `vendas_ganhas`: vendas ganhas no mês (#3025, fatia 1). Vale para o mês gravado.
 * - `agendas_por_dia_util` (Nautilus 6.8, migration 9923): agendas marcadas por
 *   dia útil, de segunda a sexta. Vale do mês gravado em diante, até ser trocada,
 *   porque uma meta diária não muda de mês para mês.
 */
export const INDICADORES_DE_META = ["vendas_ganhas", "agendas_por_dia_util"] as const;
export type IndicadorDeMeta = (typeof INDICADORES_DE_META)[number];
