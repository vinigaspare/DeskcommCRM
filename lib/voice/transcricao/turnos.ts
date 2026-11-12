/**
 * A transcrição de uma ligação gravada em estéreo: a equipe no canal esquerdo e
 * o cliente no direito (é assim que a API4COM grava, medido em 12/11/2026, e é
 * assim que o navegador grava a ligação pelo WhatsApp). Cada lado é transcrito
 * sozinho, com o começo de cada trecho, e as falas se intercalam pelo tempo.
 *
 * Sem dependência de servidor: a tela de Chamadas lê o formato daqui.
 */
export const LADOS = ["equipe", "cliente"] as const;
export type Lado = (typeof LADOS)[number];

/** Um trecho do texto de um lado, com o começo em segundos desde o início da gravação. */
export interface TrechoTranscrito {
  inicioS: number;
  texto: string;
}

/** O formato de `voice_calls.transcript` para ligação de gente: o mesmo `{speaker, text, ts}` das da IA. */
export interface TurnoDaLigacao {
  speaker: Lado;
  text: string;
  /** Começo do turno, em ISO, contado a partir do começo da gravação. */
  ts: string;
}

/**
 * Intercala os dois lados pelo começo de cada trecho e junta trechos seguidos do
 * mesmo lado num turno só. Trecho vazio sai.
 */
export function intercalarTurnos(lados: Record<Lado, TrechoTranscrito[]>, comecoDaGravacao: Date): TurnoDaLigacao[] {
  const todos = LADOS.flatMap((lado) =>
    lados[lado].map((t) => ({ lado, inicioS: Math.max(0, t.inicioS), texto: t.texto.trim() })).filter((t) => t.texto),
  ).sort((a, b) => a.inicioS - b.inicioS || LADOS.indexOf(a.lado) - LADOS.indexOf(b.lado));

  const turnos: TurnoDaLigacao[] = [];
  for (const t of todos) {
    const ultimo = turnos.at(-1);
    if (ultimo && ultimo.speaker === t.lado) {
      ultimo.text = `${ultimo.text} ${t.texto}`;
      continue;
    }
    turnos.push({ speaker: t.lado, text: t.texto, ts: new Date(comecoDaGravacao.getTime() + Math.round(t.inicioS * 1000)).toISOString() });
  }
  return turnos;
}
