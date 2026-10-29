import { tagDeIdioma } from "@/lib/i18n/datas";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

/** O fuso que não precisa ser dito: o de Brasília, o da maioria dos clientes. */
const FUSO_DE_BRASILIA = "America/Sao_Paulo";

/** Por que esta entrega está saindo. Viaja no `payload` do job. */
export type MotivoDaEntrega = "primeiro_envio" | "remarcado";

/**
 * O texto do compromisso que chega ao cliente.
 *
 * Nasce do molde que já existia (`meetingDeliveryBody`) e mantém as duas coisas
 * que ele acertava e que costumam dar errado: formata no fuso do COMPROMISSO —
 * não no do servidor — e traduz para o idioma do CONTATO, não o de quem marcou.
 *
 * O que ele acrescenta são duas coisas:
 *
 *   1. aceitar **compromisso sem link** — visita e ligação não têm sala, e
 *      prometer uma porta que não existe é pior que não dizer nada;
 *   2. uma frase própria para a **remarcação**. Mandar "está marcado para…"
 *      duas vezes, com datas diferentes e sem explicação, é pior que o silêncio:
 *      a pessoa não sabe qual das duas vale, e a segunda parece erro do sistema.
 *
 * ⚠️ Há UMA régua para este texto, e é esta função. `meetingDeliveryBody`
 * continua exportada (há teste em cima dela) mas passou a DELEGAR: duas réguas
 * para o mesmo texto divergem na primeira mudança, e foi o que já aconteceu com
 * a régua das regras de isolamento.
 *
 * Recorte do PR #803, de @paulolimajr77.
 */
export function textoDoCompromisso({
  motivo = "primeiro_envio",
  startsAt,
  timeZone,
  url,
  idioma,
}: {
  /** Ausente = primeiro envio, que é o comportamento de quem não declara nada. */
  motivo?: MotivoDaEntrega;
  startsAt: string;
  timeZone: string;
  /** `null` = compromisso sem reunião online (presencial, telefone). */
  url: string | null;
  idioma: Idioma;
}): string {
  // Nautilus: o texto sai no estilo do WhatsApp (sem ponto, uma ideia por
  // linha) e com o dia escrito como gente escreve, "sexta-feira, 30/10, às
  // 15:00". O fuso em nome IANA ("America/Sao_Paulo") só aparece quando não é o
  // de Brasília, que é o de quase todo cliente: para quem recebe, era ruído.
  const etiqueta = tagDeIdioma(idioma);
  const dia = new Intl.DateTimeFormat(etiqueta, {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    timeZone,
  }).format(new Date(startsAt));
  const hora = new Intl.DateTimeFormat(etiqueta, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(startsAt));
  const fuso = timeZone === FUSO_DE_BRASILIA ? "" : ` (${timeZone})`;
  const quando = `${dia}, ${traduzir("às", idioma)} ${hora}${fuso}`;

  const abertura =
    motivo === "remarcado"
      ? url
        ? traduzir("O horário da sua reunião mudou, agora é", idioma)
        : traduzir("O horário do seu compromisso mudou, agora é", idioma)
      : url
        ? traduzir("Pronto, sua reunião ficou marcada para", idioma)
        : traduzir("Seu compromisso está marcado para", idioma);
  const link = url ? `\n${traduzir("O link da sala do Google Meet é este:", idioma)}\n${url}` : "";
  return `${abertura} ${quando}${link}`;
}
