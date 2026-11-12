/**
 * O gravador da ligação pelo WhatsApp, no navegador de quem liga.
 *
 * O WaCalls não grava: o áudio das duas pontas passa pelo `AudioContext` da
 * ligação (`hooks/voice/useVoiceCallSession.ts`). O microfone vai para o canal
 * esquerdo e a voz do cliente (o worklet que toca o PCM do WaCalls) para o
 * direito, num arquivo só: é o mesmo formato da gravação da API4COM, e o
 * servidor separa os lados para saber quem falou (`canais.ts`).
 */
export interface GravadorDaLigacao {
  /** Para a gravação e devolve o áudio (nulo quando nada foi gravado). */
  parar: () => Promise<Blob | null>;
}

function tipoSuportado(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const tipo of ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm"]) {
    if (MediaRecorder.isTypeSupported(tipo)) return tipo;
  }
  return null;
}

export function gravarLigacao(ctx: AudioContext, equipe: AudioNode, cliente: AudioNode): GravadorDaLigacao | null {
  const tipo = tipoSuportado();
  if (!tipo) return null;
  const juntar = ctx.createChannelMerger(2);
  equipe.connect(juntar, 0, 0);
  cliente.connect(juntar, 0, 1);
  const destino = ctx.createMediaStreamDestination();
  destino.channelCount = 2;
  juntar.connect(destino);
  const gravador = new MediaRecorder(destino.stream, { mimeType: tipo });
  const partes: Blob[] = [];
  gravador.ondataavailable = (e) => {
    if (e.data.size > 0) partes.push(e.data);
  };
  gravador.start(1000);
  return {
    parar: () =>
      new Promise((ok) => {
        const fechar = () => ok(partes.length ? new Blob(partes, { type: tipo.split(";")[0] }) : null);
        if (gravador.state === "inactive") return fechar();
        gravador.onstop = fechar;
        try {
          gravador.stop();
        } catch {
          fechar();
        }
      }),
  };
}

/** Manda o áudio ao servidor. Falha vira aviso no console do navegador, nunca erro na tela da ligação. */
export async function enviarGravacao(ligacaoId: string, audio: Blob): Promise<void> {
  const corpo = new FormData();
  corpo.append("audio", audio, `ligacao.${audio.type === "audio/ogg" ? "ogg" : "webm"}`);
  const r = await fetch(`/api/v1/voice/calls/${ligacaoId}/gravacao`, { method: "POST", body: corpo });
  if (!r.ok && r.status !== 409) throw new Error(`gravação não enviada (${r.status})`);
}
