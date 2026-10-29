/**
 * NAUTILUS: AS REGRAS DA MENSAGEM AGENDADA PELO ATENDENTE — puras, sem banco.
 *
 * O atendente escreve no Inbox, escolhe dia e hora, e a rodada
 * `cron/scheduled-messages` envia no horário pelo mesmo caminho da resposta
 * manual. Aqui mora só o que se decide sem banco: se o horário pedido serve e se
 * a mensagem ainda deve sair quando chega a hora.
 */

/** A rodada roda de minuto em minuto: menos que isso seria "enviar agora". */
export const ANTECEDENCIA_MINIMA_MS = 60_000;
/** Agendamento além disso é esquecido por quem agendou antes de sair. */
export const HORIZONTE_MAXIMO_MS = 90 * 24 * 60 * 60 * 1000;
/** Tamanho máximo do texto, o mesmo da CHECK da tabela. */
export const TAMANHO_MAXIMO = 4096;
/**
 * Linha presa em `sending` por mais que isso volta a ser tentada. O envio é
 * idempotente pelo `message_id`, então tentar de novo relê a mensagem já criada
 * em vez de mandar outra.
 */
export const PRESA_EM_ENVIO_MS = 10 * 60 * 1000;

export type HorarioDoAgendamento = "ok" | "cedo_demais" | "longe_demais";

export function validarHorario(sendAt: Date, agora: Date): HorarioDoAgendamento {
  const falta = sendAt.getTime() - agora.getTime();
  if (!Number.isFinite(falta) || falta < ANTECEDENCIA_MINIMA_MS) return "cedo_demais";
  if (falta > HORIZONTE_MAXIMO_MS) return "longe_demais";
  return "ok";
}

export type DecisaoNoDisparo = "enviar" | "cliente_respondeu";

/**
 * Na hora de sair, a mensagem ainda vale?
 *
 * Com `cancelIfReplied`, qualquer mensagem do cliente DEPOIS do agendamento
 * cancela: a confirmação que o atendente programou já foi respondida, ou a
 * conversa mudou de assunto, e mandar o texto antigo pareceria robô.
 */
export function decidirNoDisparo(input: {
  cancelIfReplied: boolean;
  criadaEm: string;
  ultimaDoCliente: string | null;
}): DecisaoNoDisparo {
  if (!input.cancelIfReplied || !input.ultimaDoCliente) return "enviar";
  return new Date(input.ultimaDoCliente).getTime() > new Date(input.criadaEm).getTime()
    ? "cliente_respondeu"
    : "enviar";
}
