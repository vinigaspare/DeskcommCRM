import { addDays, format, isSameMonth, startOfWeek } from "date-fns";

import { diaLocalISO } from "@/lib/agenda/fuso";

import type { Agendamento, VisaoDaAgenda } from "./tipos";

/**
 * OS NÚMEROS DO TOPO DA AGENDA (base E, Etapa 7).
 *
 * Saem só dos compromissos que a tela JÁ carregou para o período que a grade
 * mostra. Nenhuma rota nova, nenhuma conta sobre o que não está na tela: o
 * número é verdadeiro para o que a pessoa está vendo, e mais nada.
 *
 * Ocupação do Google fica de fora de todos: é bloco de terceiro, não é horário
 * marcado por esta equipe.
 */
export interface NumerosDoPeriodo {
  /** Horários de pé (não cancelados) no período carregado. */
  marcados: number;
  /** Os de pé que caem no dia de hoje da organização. */
  deHoje: number;
  /** Aguardando confirmação. */
  aConfirmar: number;
  /** Marcados como "não compareceu". */
  faltas: number;
}

export function numerosDoPeriodo(
  agendamentos: readonly Agendamento[],
  hojeISO: string,
  fuso: string,
): NumerosDoPeriodo {
  const numeros: NumerosDoPeriodo = { marcados: 0, deHoje: 0, aConfirmar: 0, faltas: 0 };
  for (const a of agendamentos) {
    if (a.origem === "google_sync" || a.situacao === "cancelled") continue;
    numeros.marcados += 1;
    if (diaLocalISO(new Date(a.comeca), fuso) === hojeISO) numeros.deHoje += 1;
    if (a.situacao === "pending") numeros.aConfirmar += 1;
    if (a.situacao === "no_show") numeros.faltas += 1;
  }
  return numeros;
}

/**
 * O dia de hoje está no período que a grade desenha?
 *
 * Fora dele, os compromissos de hoje não foram carregados, e escrever "Hoje 0"
 * seria afirmar uma agenda vazia que ninguém conferiu. A tela troca o cartão
 * para o total do período nesse caso.
 *
 * `ancora` é a data de calendário da grade (meio-dia local), a mesma régua que
 * `GradeDaAgenda` usa para montar as colunas.
 */
export function hojeEstaNaVisao(visao: VisaoDaAgenda, ancora: Date, hojeISO: string): boolean {
  if (visao === "dia") return format(ancora, "yyyy-MM-dd") === hojeISO;
  if (visao === "semana") {
    const inicio = startOfWeek(ancora, { weekStartsOn: 0 });
    return (
      format(inicio, "yyyy-MM-dd") <= hojeISO && hojeISO <= format(addDays(inicio, 6), "yyyy-MM-dd")
    );
  }
  return isSameMonth(new Date(`${hojeISO}T12:00:00`), ancora);
}
