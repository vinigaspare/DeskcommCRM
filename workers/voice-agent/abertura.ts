/**
 * NAUTILUS (6.6): quem atendeu a ligação que a IA fez.
 *
 * Nas quatro ligações reais de 10 e 11/11/2026, quem atendeu primeiro foi o
 * filtro de chamadas do celular ("Se você disser seu nome e o motivo da
 * ligação, eu vou ver se essa pessoa está disponível"). A IA tomou isso por
 * fala da pessoa: cumprimentou por cima, foi cortada e cumprimentou de novo.
 *
 * Por isso, no começo da ligação, a ponte não deixa a sessão responder
 * sozinha: espera a transcrição da primeira fala e decide por aqui. A regra
 * é por palavra, em português, e erra para o lado de "pessoa": na dúvida, a
 * IA conversa como sempre.
 */

export type QuemAtendeu = "filtro" | "aguarde" | "caixa_postal" | "pessoa" | "nada";

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** O assistente do celular pede nome e motivo (iPhone, Google, Samsung). */
const FILTRO = [
  /\btriagem\b/,
  /\bfiltr(o|ando|agem) de chamadas?\b/,
  /\b(diga|disser|dizer|fale|falar|grave|gravar|informe|informar)( o| a)?( seu| o seu| sua)? nome\b/,
  /\bseu nome e (o )?motivo\b/,
  /\bmotivo da (sua )?(ligacao|chamada)\b/,
  /\bquem (esta|e que esta) ligando\b/,
  /\bidentifique se\b/,
];

/** O assistente avisa que foi chamar a pessoa: a IA fica calada. */
const AGUARDE = [/\baguarde\b/, /\bum (momento|minuto|instante)\b/, /\bso um (minuto|instante|segundo)\b/, /\bvou (ver|verificar|avisar)\b/, /\bestou (vendo|verificando)\b/];

/** Caixa postal ou gravação da operadora: ninguém vai atender. */
const CAIXA_POSTAL = [
  /\bcaixa (postal|de mensage(m|ns))\b/,
  /\bdeixe (a |o |sua |seu |uma |um )?(mensagem|recado)\b/,
  /\bapos o (sinal|bipe|bip)\b/,
  /\bgrave (a |o |sua |seu )?(mensagem|recado)\b/,
  /\bnao (pode|podera|consegue) atender\b/,
  /\bnao (esta|se encontra) disponivel\b/,
  /\bfora da area\b/,
  /\besta desligado\b/,
  /\bnao existe\b/,
  /\bsujeita a cobranca\b/,
];

export function quemAtendeu(transcricao: string): QuemAtendeu {
  const t = normalizar(transcricao);
  if (!t) return "nada";
  // O filtro vem primeiro: "vou ver se essa pessoa está disponível" é dele.
  if (FILTRO.some((r) => r.test(t))) return "filtro";
  if (CAIXA_POSTAL.some((r) => r.test(t))) return "caixa_postal";
  if (AGUARDE.some((r) => r.test(t))) return "aguarde";
  return "pessoa";
}

/**
 * Dita à IA quando alguém pede que ela se identifique. Neutra de propósito:
 * a regra acima também casa com uma pessoa perguntando "quem está ligando?",
 * e a resposta serve aos dois.
 */
export const INSTRUCAO_AO_FILTRO =
  "Quem atendeu pediu que você se identifique (pode ser o assistente automático do celular). " +
  "Responda numa frase só, sem cumprimentar de novo: seu nome, que é assistente virtual da empresa e o motivo da ligação. " +
  "Depois fique em silêncio e espere a pessoa falar.";

/** Dita à IA quando a pessoa fala depois de a IA já ter começado a se apresentar. */
export const INSTRUCAO_SEM_REPETIR_A_SAUDACAO =
  "Você já começou a se apresentar, e a fala pode ter sido cortada no meio. Não repita a saudação. " +
  "Responda ao que a pessoa acabou de dizer; se ela não ouviu o motivo da ligação, diga só o motivo, em uma frase.";
