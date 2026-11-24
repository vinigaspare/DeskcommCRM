import type { Lead } from "@/lib/types/leads";
import type {
  ColunaDoQuadro,
  OpcoesDoQuadro,
  ResumoDoFunilNoBanco,
} from "@/lib/kanban/quadro-por-etapa";

export interface PipelineVocabulary {
  lead?: string;
  deal?: string;
  won?: string;
  lost?: string;
}

export interface Pipeline {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  description: string | null;
  is_default: boolean;
  is_archived: boolean;
  position: number;
  vocabulary: PipelineVocabulary;
  settings: Record<string, unknown>;
}

export interface Stage {
  id: string;
  organization_id: string;
  pipeline_id: string;
  name: string;
  slug: string;
  position: number;
  color: string | null;
  is_won: boolean;
  is_lost: boolean;
  is_archived: boolean;
  expected_duration_hours: number | null;
  /**
   * Probabilidade de GANHO da etapa, 0–100 (migration 0426). `null` = sem
   * calibração — a coluna do quadro só mostra a linha "ponderado" quando a
   * etapa tem número, para não exibir um zero que ninguém calibrou.
   *
   * `is_won`/`is_lost` valem 100 e 0 na regra (`lib/leads/previsao.ts`).
   */
  win_probability?: number | null;
}

export interface BoardData {
  pipeline: Pipeline;
  stages: Stage[];
  /**
   * Os negócios CARREGADOS, já filtrados pelo banco: a página de cada coluna
   * (mais o que o "Carregar mais" trouxe). NÃO é o funil inteiro — o total de
   * cada coluna está em `colunas`.
   */
  leads: Lead[];
  /** Por etapa: total com os filtros, soma por moeda e quantos já vieram. */
  colunas?: Record<string, ColunaDoQuadro>;
  /** O resumo do funil inteiro, sem os filtros (`ResumoDoFunil`). */
  resumo?: ResumoDoFunilNoBanco | null;
  /** O que a barra oferece: etiquetas e motivos do funil inteiro. */
  opcoes?: OpcoesDoQuadro | null;
  /**
   * O negócio do `?lead=` quando ele não está em `leads` (fora do filtro ou do
   * recorte): o dossiê abre por ele, e a coluna não o mostra.
   */
  lead_pedido?: Lead | null;
  /** A pergunta que este quadro responde (filtros + visão), para o cache. */
  assinatura?: string;
}
