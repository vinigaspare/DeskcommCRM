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

/**
 * O que o Whisper escreve quando o trecho não tem fala (tom de chamada, música,
 * ruído): legendas e agradecimentos de vídeo do YouTube, nos quais ele foi
 * treinado. Medido em 12/11/2026 na caixa postal de um celular: "Legendas pela
 * comunidade Amara.org" e "Thank you.". Sai do texto em vez de virar fala do cliente.
 */
const ALUCINACOES_CONHECIDAS = [
  /legendas? (pela|por) comunidade amara\.org/gi,
  /subt[ií]tulos? (realizados )?por la comunidad de amara\.org/gi,
  /\bamara\.org\b/gi,
  /obrigad[oa] por assistir[.!]?/gi,
  /gracias por ver( el video)?[.!]?/gi,
  /(^|\s)thank you( for watching)?[.!]?(?=\s|$)/gi,
  /inscreva-se no canal[.!]?/gi,
];

export function semAlucinacao(texto: string): string {
  let t = texto;
  for (const r of ALUCINACOES_CONHECIDAS) t = t.replace(r, " ");
  return t.replace(/\s+/g, " ").trim();
}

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
    lados[lado].map((t) => ({ lado, inicioS: Math.max(0, t.inicioS), texto: semAlucinacao(t.texto) })).filter((t) => /\p{L}{2,}/u.test(t.texto)),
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
