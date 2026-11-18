import type { Agendamento } from "./tipos";

/**
 * A SEGUNDA LINHA de um horário, no bloco da grade e na lista do dia (base E).
 *
 * O desenho põe a hora e o nome em cima e o TIPO embaixo ("Avaliação"). O
 * `titulo` gravado costuma ser o próprio nome do cliente, e repeti-lo embaixo
 * do nome era o que a tela mostrava ("Patrícia Lima · Patrícia Lima"). Por isso
 * a ordem: o tipo; sem tipo, o título, e só quando ele diz algo que a primeira
 * linha ainda não disse. `null` quando não há o que acrescentar.
 */
export function segundaLinha(a: Pick<Agendamento, "tipo" | "titulo" | "quemSeraAtendido">): string | null {
  if (a.tipo) return a.tipo;
  if (!a.quemSeraAtendido) return null;
  const titulo = a.titulo.trim();
  if (!titulo || titulo.toLocaleLowerCase() === a.quemSeraAtendido.trim().toLocaleLowerCase()) return null;
  return titulo;
}
