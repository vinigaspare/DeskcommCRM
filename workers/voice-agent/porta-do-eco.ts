/**
 * NAUTILUS (6.6): a voz da própria IA volta pela linha e ela se interrompe.
 *
 * Na gravação da ligação de 11/11/2026 (canais separados), enquanto a IA
 * falava, o lado da pessoa trazia o eco dela: "Olá, Vinicius" voltou como
 * "Olá, bem-vindo" e cortou a fala no meio, duas vezes. Medido por trecho:
 * a fala de verdade da pessoa ficou entre -12 e -18 dBFS de média; o eco e o
 * ruído durante a fala da IA, entre -26 e -49 dBFS.
 *
 * Enquanto a IA fala (e um pouco depois, pela cauda do eco), o quadro de
 * entrada só passa para a OpenAI quando a pessoa fala mais alto que o eco:
 * três quadros seguidos acima do limiar abrem a porta, e ela fecha 200 ms
 * depois de o som cair. O resto vira silêncio, do mesmo tamanho, para a
 * detecção de turno seguir no tempo certo. Simulado sobre aquela gravação:
 * todos os ecos somem e todas as falas da pessoa passam.
 */

export const LIMIAR_DO_ECO_DBFS = -20;
/** Por quanto tempo depois do último quadro da IA o eco ainda chega. */
export const CAUDA_DO_ECO_MS = 300;
const QUADROS_PARA_ABRIR = 3;
const QUADROS_ABERTA_DEPOIS = 10;

/** Nível RMS de um trecho PCM16 little-endian, em dBFS. */
export function nivelDbfs(pcm: Buffer): number {
  const amostras = Math.floor(pcm.length / 2);
  if (amostras === 0) return -Infinity;
  let soma = 0;
  for (let i = 0; i < amostras; i += 1) {
    const v = pcm.readInt16LE(i * 2);
    soma += v * v;
  }
  const rms = Math.sqrt(soma / amostras);
  return rms === 0 ? -Infinity : 20 * Math.log10(rms / 32768);
}

export class PortaDoEco {
  private acima = 0;
  private aberta = 0;

  constructor(private readonly limiar = LIMIAR_DO_ECO_DBFS) {}

  /** Devolve o quadro como veio, ou silêncio do mesmo tamanho. */
  filtrar(pcm: Buffer, iaFalando: boolean): Buffer {
    if (!iaFalando) {
      this.acima = 0;
      this.aberta = 0;
      return pcm;
    }
    const alto = nivelDbfs(pcm) > this.limiar;
    this.acima = alto ? this.acima + 1 : 0;
    if (this.acima >= QUADROS_PARA_ABRIR) this.aberta = QUADROS_ABERTA_DEPOIS;
    const passa = this.aberta > 0;
    if (!alto) this.aberta = Math.max(0, this.aberta - 1);
    return passa ? pcm : Buffer.alloc(pcm.length);
  }
}
