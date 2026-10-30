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

/** As repetições que o atendente pode escolher. `null` = sai uma vez só. */
export const REPETICOES = ["semanal"] as const;
export type Repeticao = (typeof REPETICOES)[number];

const SEMANA_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * O horário da próxima da série semanal: o mesmo dia da semana e a mesma hora,
 * 7 dias depois da que acabou de sair. Se a rodada atrasou mais de uma semana
 * (servidor parado), pula para a primeira semana que ainda está à frente, em vez
 * de soltar de uma vez as ocorrências perdidas.
 */
export function proximaDaSerie(sendAt: string, agora: Date): Date {
  let proxima = new Date(sendAt).getTime() + SEMANA_MS;
  const minimo = agora.getTime() + ANTECEDENCIA_MINIMA_MS;
  while (proxima < minimo) proxima += SEMANA_MS;
  return new Date(proxima);
}
