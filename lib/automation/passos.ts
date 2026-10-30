/**
 * NAUTILUS: OS PASSOS DE FLUXO DA AUTOMAÇÃO — esperar e "se" (ramificação sim/não).
 *
 * Até aqui uma automação era uma fila: gatilho → condições → ações, tudo de uma
 * vez. Os dois passos novos moram DENTRO de `automation_rules.actions`, como
 * qualquer ação, para que a regra continue sendo a mesma linha de sempre:
 *
 * - `esperar` ({ quantidade, unidade }): o motor para ali, grava onde parou em
 *   `automation_rule_waits` e a rodada `cron/automation-waits` retoma na hora
 *   marcada, com os dados do lead e do contato relidos naquele momento.
 * - `se` ({ combinar, condicoes, sim, nao }): confere as condições e segue por
 *   UM dos dois caminhos. O passo que vem DEPOIS do "se" na mesma lista é a
 *   junção: roda quando o caminho escolhido acaba, seja ele qual for. Assim a
 *   árvore continua uma árvore, sem grafo nem coluna nova.
 *
 * Tudo que lia `actions` como lista plana (laço de lead, rodízio, segredo do
 * webhook, funil citado) passa a descer pelos caminhos com `cadaAcao`. Um passo
 * é endereçado pelo CAMINHO: índices e saídas, `[2, "sim", 0]` = a primeira ação
 * do "sim" do terceiro passo. É o que a espera grava e o que a Atividade mostra.
 */

export const PASSO_ESPERAR = "esperar" as const;
export const PASSO_SE = "se" as const;
export const PASSOS_DE_FLUXO = [PASSO_ESPERAR, PASSO_SE] as const;
export type PassoDeFluxo = (typeof PASSOS_DE_FLUXO)[number];

export const UNIDADES_DA_ESPERA = ["minutos", "horas", "dias"] as const;
export type UnidadeDaEspera = (typeof UNIDADES_DA_ESPERA)[number];

const MINUTOS_POR_UNIDADE: Record<UnidadeDaEspera, number> = { minutos: 1, horas: 60, dias: 1440 };
/** 30 dias: mais que isso é campanha, não espera. */
export const ESPERA_MAXIMA_EM_MINUTOS = 30 * 1440;

/** Passos (de qualquer tipo) na árvore inteira. */
export const MAXIMO_DE_PASSOS = 30;
/** Um "se" dentro de outro, até três níveis. */
export const PROFUNDIDADE_MAXIMA = 3;
/** Passos numa mesma lista (o topo, ou um caminho). */
export const MAXIMO_POR_CAMINHO = 10;

export type SaidaDoSe = "sim" | "nao";
export type Caminho = ReadonlyArray<number | SaidaDoSe>;

export interface AcaoCrua {
  type: string;
  config?: Record<string, unknown>;
}

export function ehPassoDeFluxo(tipo: string): tipo is PassoDeFluxo {
  return (PASSOS_DE_FLUXO as readonly string[]).includes(tipo);
}

/** Os dois caminhos de um "se", lidos com defesa: `actions` é jsonb sem schema no banco. */
export function caminhosDoSe(acao: AcaoCrua): Record<SaidaDoSe, AcaoCrua[]> {
  const lista = (v: unknown) => (Array.isArray(v) ? (v as AcaoCrua[]).filter((a) => a && typeof a.type === "string") : []);
  return { sim: lista(acao.config?.sim), nao: lista(acao.config?.nao) };
}

/** Minutos de uma espera gravada; `null` quando a config não é uma espera válida. */
export function minutosDaEspera(config: Record<string, unknown> | undefined): number | null {
  const quantidade = config?.quantidade;
  const unidade = config?.unidade;
  if (typeof quantidade !== "number" || !Number.isInteger(quantidade) || quantidade < 1) return null;
  if (typeof unidade !== "string" || !(UNIDADES_DA_ESPERA as readonly string[]).includes(unidade)) return null;
  const minutos = quantidade * MINUTOS_POR_UNIDADE[unidade as UnidadeDaEspera];
  return minutos <= ESPERA_MAXIMA_EM_MINUTOS ? minutos : null;
}

/** "3 dias", "1 hora", "45 minutos". */
export function textoDaEspera(config: Record<string, unknown> | undefined): string {
  const q = typeof config?.quantidade === "number" ? config.quantidade : 0;
  const u = config?.unidade;
  if (u === "dias") return `${q} ${q === 1 ? "dia" : "dias"}`;
  if (u === "horas") return `${q} ${q === 1 ? "hora" : "horas"}`;
  return `${q} ${q === 1 ? "minuto" : "minutos"}`;
}

/** Visita cada passo da árvore (de fluxo ou não), em ordem, com o caminho dele. */
export function cadaPasso(
  acoes: ReadonlyArray<AcaoCrua> | undefined,
  visitar: (acao: AcaoCrua, caminho: Caminho) => void,
  prefixo: Caminho = [],
): void {
  for (const [i, acao] of (acoes ?? []).entries()) {
    if (!acao || typeof acao.type !== "string") continue;
    const caminho = [...prefixo, i];
    visitar(acao, caminho);
    if (acao.type === PASSO_SE) {
      const { sim, nao } = caminhosDoSe(acao);
      cadaPasso(sim, visitar, [...caminho, "sim"]);
      cadaPasso(nao, visitar, [...caminho, "nao"]);
    }
  }
}

/** As ações de verdade (sem esperar e sem "se"), de todos os caminhos. */
export function cadaAcao(acoes: ReadonlyArray<AcaoCrua> | undefined): AcaoCrua[] {
  const todas: AcaoCrua[] = [];
  cadaPasso(acoes, (a) => {
    if (!ehPassoDeFluxo(a.type)) todas.push(a);
  });
  return todas;
}

/** A regra tem espera ou ramificação? O editor em lista não sabe editá-la. */
export function temPassoDeFluxo(acoes: ReadonlyArray<AcaoCrua> | undefined): boolean {
  let tem = false;
  cadaPasso(acoes, (a) => {
    if (ehPassoDeFluxo(a.type)) tem = true;
  });
  return tem;
}

/** A lista em que o caminho aponta e o índice dentro dela; `null` se o caminho não existe. */
export function listaDoCaminho(
  acoes: ReadonlyArray<AcaoCrua>,
  caminho: Caminho,
): { lista: ReadonlyArray<AcaoCrua>; indice: number } | null {
  let lista = acoes;
  for (let k = 0; k < caminho.length - 1; k += 2) {
    const i = caminho[k];
    const saida = caminho[k + 1];
    if (typeof i !== "number" || (saida !== "sim" && saida !== "nao")) return null;
    const se = lista[i];
    if (!se || se.type !== PASSO_SE) return null;
    lista = caminhosDoSe(se)[saida];
  }
  const ultimo = caminho[caminho.length - 1];
  return typeof ultimo === "number" ? { lista, indice: ultimo } : null;
}

/** `[2, "sim", 0]` → "2.sim.0" (chave estável para mapa e para a Atividade). */
export function chaveDoCaminho(caminho: Caminho): string {
  return caminho.join(".");
}

/** "2.sim.0" → `[2, "sim", 0]`; `null` quando o texto não é um caminho. */
export function caminhoDaChave(chave: unknown): Caminho | null {
  if (typeof chave !== "string" || chave === "") return null;
  const partes = chave.split(".");
  const caminho: Array<number | SaidaDoSe> = [];
  for (const [k, p] of partes.entries()) {
    if (k % 2 === 0) {
      if (!/^\d+$/.test(p)) return null;
      caminho.push(Number(p));
    } else {
      if (p !== "sim" && p !== "nao") return null;
      caminho.push(p);
    }
  }
  return caminho.length % 2 === 1 ? caminho : null;
}

/** Quantos "se" encadeados há no caminho mais fundo. */
export function profundidade(acoes: ReadonlyArray<AcaoCrua> | undefined): number {
  let maior = 0;
  cadaPasso(acoes, (a, caminho) => {
    if (a.type === PASSO_SE) maior = Math.max(maior, (caminho.length + 1) / 2);
  });
  return maior;
}
