/**
 * Quanto dura um áudio — e se ele passa do que a IA deve responder sozinha.
 *
 * ═══ Por que existe (Bloco 6, passo 6.1 do plano do pós-virada) ═══
 *
 * O único teto da transcrição era o de 25 MB, e uma nota de voz do WhatsApp
 * (Opus, ~16 kbit/s) leva horas para chegar nele. Um áudio de 12 minutos era
 * transcrito e respondido pela IA como uma pergunta curta. O pedido é o
 * contrário: áudio longo demais vai para o atendente, com aviso, e a IA não
 * responde em cima dele.
 *
 * ═══ Como mede ═══
 *
 * Sem ffmpeg e sem dependência: a nota de voz do WhatsApp é Ogg, e o último
 * cabeçalho de página de um Ogg traz a posição em amostras (`granule position`)
 * do fim do áudio. Opus conta sempre a 48 kHz, descontado o `pre-skip` do
 * cabeçalho `OpusHead`; Vorbis conta na taxa do cabeçalho de identificação.
 *
 * Formato que este leitor não conhece (mp3, m4a) devolve `null`. A leitura é
 * só um atalho: o cabeçalho é escrito por quem gerou o arquivo. Para o áudio do
 * cliente, a guarda do worker (`workers/media-derive-worker.ts`) MEDE a duração
 * decodificando (`medir-duracao.ts`) sempre que o cabeçalho não já passa do
 * limite, e áudio que não dá para medir não vai para a transcrição.
 */

/**
 * O teto, em segundos, do áudio que a IA responde sozinha. Acima dele a
 * conversa passa para uma pessoa.
 *
 * 5 minutos é escolha desta implementação, registrada no plano: é muito acima
 * de qualquer pergunta falada e abaixo do áudio que é, na prática, uma reunião.
 * Mudar aqui muda o desfecho de todo áudio longo de toda empresa.
 */
export const LIMITE_DO_AUDIO_PARA_IA_SEGUNDOS = 5 * 60;

const OGG = Buffer.from("OggS", "latin1");

/** Duração em segundos de um Ogg (Opus ou Vorbis). `null` quando não dá para saber. */
export function duracaoDoAudioEmSegundos(buffer: Buffer): number | null {
  if (buffer.length < 28 || !buffer.subarray(0, 4).equals(OGG)) return null;

  const taxa = taxaEPreSkip(buffer);
  if (!taxa) return null;

  // O último cabeçalho de página válido, de trás para a frente.
  for (let i = buffer.length - 27; i >= 0; i--) {
    if (buffer[i] !== 0x4f || !buffer.subarray(i, i + 4).equals(OGG)) continue;
    if (buffer[i + 4] !== 0) continue; // versão do formato
    const granule = buffer.readBigInt64LE(i + 6);
    // -1 = página sem amostra terminando nela; o fim do áudio está antes.
    if (granule < BigInt(0)) continue;
    const amostras = Number(granule) - taxa.preSkip;
    if (amostras <= 0) return 0;
    return amostras / taxa.hz;
  }
  return null;
}

/** A taxa em que o `granule` conta e o `pre-skip`, lidos do primeiro pacote. */
function taxaEPreSkip(buffer: Buffer): { hz: number; preSkip: number } | null {
  const segmentos = buffer[26] ?? 0;
  const inicio = 27 + segmentos;
  if (buffer.length < inicio + 19) return null;
  const pacote = buffer.subarray(inicio);
  if (pacote.subarray(0, 8).toString("latin1") === "OpusHead") {
    return { hz: 48_000, preSkip: pacote.readUInt16LE(10) };
  }
  if (pacote[0] === 0x01 && pacote.subarray(1, 7).toString("latin1") === "vorbis") {
    const hz = pacote.readUInt32LE(12);
    return hz > 0 ? { hz, preSkip: 0 } : null;
  }
  return null;
}

/** O áudio passa do teto da IA? Duração desconhecida nunca passa. */
export function audioLongoDemaisParaIA(
  segundos: number | null,
  limite: number = LIMITE_DO_AUDIO_PARA_IA_SEGUNDOS,
): boolean {
  return segundos !== null && segundos > limite;
}

/** "12 min 30 s" — para o motivo que o atendente lê. */
export function duracaoLegivel(segundos: number): string {
  const total = Math.round(segundos);
  const min = Math.floor(total / 60);
  const s = total % 60;
  if (min === 0) return `${s} s`;
  return s === 0 ? `${min} min` : `${min} min ${s} s`;
}
