/**
 * NAUTILUS (6.6): a fala da IA pela ElevenLabs, no lugar da voz da OpenAI.
 *
 * Na primeira ligação real (10/11/2026) o Vinicius reprovou a voz da OpenAI
 * (marin e cedar) e as abertas que rodam sem placa de vídeo (Kokoro e Piper).
 * Com a ElevenLabs, a OpenAI continua ouvindo e pensando (a sessão em tempo
 * real passa a responder em texto) e só a fala sai daqui.
 *
 * O texto chega aos pedaços; cada frase completa vira um pedido de fala em
 * fluxo (`/stream`, já em μ-law 8 kHz, o formato do telefone), na ordem em que
 * foi escrita. Quando a pessoa começa a falar, `interromper()` descarta o que
 * ainda não tocou: sem isso a IA seguia falando por cima dela.
 *
 * Nada aqui loga a chave nem o texto da fala.
 */

type Fetch = typeof fetch;

export interface ConfigDaVozElevenLabs {
  apiKey: string;
  voiceId: string;
  /** `eleven_flash_v2_5` por padrão: a de menor demora, com português. */
  modelo?: string;
}

export const MODELO_ELEVENLABS_PADRAO = "eleven_flash_v2_5";

/** Fim de frase: ponto, interrogação, exclamação ou reticências seguidos de espaço. */
const FIM_DE_FRASE = /[.!?…]+["')\]]?\s/;
/** Frase longa sem ponto: corta na última vírgula para não esperar demais. */
const LIMITE_SEM_PONTO = 160;

/**
 * O modelo às vezes narra a ferramenta em vez de chamá-la
 * ("...Até mais! (functions.encerrar_chamada)"). Isso nunca pode virar fala.
 */
export function limparParaFalar(texto: string, nomesDeFerramentas: string[]): string {
  let limpo = texto;
  for (const nome of nomesDeFerramentas) {
    limpo = limpo
      .replace(new RegExp(`[\\(\\{\\[][^)}\\]]*${nome}[^)}\\]]*[\\)\\}\\]]`, "gi"), "")
      .replace(new RegExp(`functions?\\.${nome}`, "gi"), "")
      .replace(new RegExp(nome, "gi"), "");
  }
  return limpo.replace(/\s+/g, " ").trim();
}

/** Separa as frases já completas do resto que ainda está chegando. */
export function separarFrases(texto: string): { prontas: string[]; resto: string } {
  const prontas: string[] = [];
  let resto = texto;
  for (;;) {
    const m = FIM_DE_FRASE.exec(resto);
    if (m) {
      prontas.push(resto.slice(0, m.index + m[0].length).trim());
      resto = resto.slice(m.index + m[0].length);
      continue;
    }
    if (resto.length > LIMITE_SEM_PONTO) {
      const virgula = resto.lastIndexOf(", ");
      if (virgula > 40) {
        prontas.push(resto.slice(0, virgula + 1).trim());
        resto = resto.slice(virgula + 2);
        continue;
      }
    }
    return { prontas: prontas.filter(Boolean), resto };
  }
}

export class FalaElevenLabs {
  private geracao = 0;
  private pendente = "";
  private fila: Promise<void> = Promise.resolve();
  private pedidosEmCurso = 0;
  /** Um por geração: `interromper()` cancela de uma vez tudo o que está aberto. */
  private abortar = new AbortController();
  /** Resolve quando a última frase pedida começa a tocar (ou desiste). */
  private ultimaComecou: Promise<void> = Promise.resolve();
  /** Caracteres mandados à ElevenLabs: é por eles que ela cobra. */
  caracteres = 0;

  constructor(
    private readonly cfg: ConfigDaVozElevenLabs,
    private readonly aoAudio: (ulaw: Buffer) => void,
    private readonly opcoes: { ferramentas: string[]; callId: string; fetch?: Fetch } = {
      ferramentas: [],
      callId: "",
    },
  ) {}

  /** Ainda há fala sendo gerada: quem encerra a ligação espera. */
  get ocupada(): boolean {
    return this.pedidosEmCurso > 0 || this.pendente.trim().length > 0;
  }

  chegouTexto(delta: string) {
    this.pendente += delta;
    const { prontas, resto } = separarFrases(this.pendente);
    this.pendente = resto;
    for (const frase of prontas) this.falar(frase);
  }

  terminouResposta() {
    const resto = this.pendente;
    this.pendente = "";
    if (resto.trim()) this.falar(resto);
  }

  /** A pessoa começou a falar: o que não tocou é descartado. */
  interromper() {
    this.geracao += 1;
    this.pendente = "";
    this.abortar.abort();
    this.abortar = new AbortController();
  }

  private pedir(frase: string, signal: AbortSignal): Promise<Response> {
    this.caracteres += frase.length;
    const url =
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(this.cfg.voiceId)}/stream` +
      `?output_format=ulaw_8000`;
    return (this.opcoes.fetch ?? fetch)(url, {
      method: "POST",
      headers: {
        "xi-api-key": this.cfg.apiKey,
        "Content-Type": "application/json",
        Accept: "audio/basic",
      },
      body: JSON.stringify({
        text: frase,
        model_id: this.cfg.modelo ?? MODELO_ELEVENLABS_PADRAO,
        language_code: "pt",
      }),
      signal,
    });
  }

  /**
   * A frase seguinte é pedida quando a anterior COMEÇA a tocar, não quando
   * termina. Pedir só depois do fim deixava um buraco de 0,2 a 0,3 s entre
   * uma frase e outra (medido na gravação da ligação de 11/11/2026). Nunca há
   * mais de dois pedidos abertos: o plano gratuito da ElevenLabs aceita dois
   * ao mesmo tempo.
   */
  private falar(fraseBruta: string) {
    const frase = limparParaFalar(fraseBruta, this.opcoes.ferramentas);
    if (!frase) return;
    const minhaGeracao = this.geracao;
    const signal = this.abortar.signal;
    this.pedidosEmCurso += 1;
    let comecou: () => void = () => undefined;
    const anteriorComecou = this.ultimaComecou;
    this.ultimaComecou = new Promise<void>((r) => (comecou = r));
    const pedido = anteriorComecou.then(() => (minhaGeracao === this.geracao ? this.pedir(frase, signal) : null));
    // A falha é tratada quando a vez dela chega; sem isto o Node a acusa antes.
    pedido.catch(() => undefined);
    this.fila = this.fila
      .then(async () => {
        const resposta = await pedido;
        comecou();
        if (!resposta || minhaGeracao !== this.geracao) return;
        if (!resposta.ok || !resposta.body) {
          console.error(
            `[elevenlabs] call=${this.opcoes.callId} fala recusada: HTTP ${resposta.status}`,
          );
          return;
        }
        const leitor = resposta.body.getReader();
        for (;;) {
          const { done, value } = await leitor.read();
          if (done) break;
          if (minhaGeracao !== this.geracao) {
            await leitor.cancel().catch(() => undefined);
            break;
          }
          if (value?.length) this.aoAudio(Buffer.from(value));
        }
      })
      .catch((err: unknown) => {
        const nome = err instanceof Error ? err.name : "";
        if (nome !== "AbortError") {
          console.error(
            `[elevenlabs] call=${this.opcoes.callId} fala falhou:`,
            err instanceof Error ? err.message : err,
          );
        }
      })
      .finally(() => {
        comecou();
        this.pedidosEmCurso -= 1;
      });
  }
}
