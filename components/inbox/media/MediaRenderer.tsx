"use client";
import { useT } from "@/hooks/i18n/useT";
import { DERIVACAO_TERMINADA, MARCADOR_NAO_LIDA } from "@/lib/messaging/media/derivable";
import type { Message } from "@/lib/types/messaging";

import { AudioPlayer } from "./AudioPlayer";
import { DocumentCard } from "./DocumentCard";
import { ImageMedia } from "./ImageMedia";
import { nomeOriginalDoDocumento } from "./media-utils";
import { StickerMedia } from "./StickerMedia";
import { VideoMedia } from "./VideoMedia";

/**
 * Quanto tempo o balão sustenta o "Transcrevendo…" de um áudio ainda sem
 * status. Null não garante que a derivação vá acontecer: ela só é pedida pela
 * ingestão do canal, e o worker pula grupo — o áudio do composer, o de grupo e
 * o antigo ficam null para sempre. Passado o teto, o aviso some mesmo sem texto.
 *
 * NÃO é o teto do drain (120s): aquele mede quanto o CLIENTE espera a resposta,
 * este quanto o aviso continua verdadeiro. Medição do drain.ts: conclusão de
 * transcrição p50/p90 = 14s/407s; 10 min cobre o p90 com folga, e a cauda
 * longa (p99 2538s) é retry após falha, não transcrição em andamento.
 */
const TETO_AVISO_TRANSCREVENDO_MS = 10 * 60_000;

/**
 * Dispatcher de mídia por message.type (Onda 1). Tipo com mídia mas sem
 * renderer dedicado (location/contact futuros) cai no DocumentCard —
 * sempre dá pro atendente baixar o arquivo.
 */
export function MediaRenderer({
  message,
  agora,
}: {
  message: Message;
  /** O relógio do MessageBubble (tick de 60s): é ele que tira o aviso vencido da tela. */
  agora: number;
}) {
  const t = useT();
  const isOutbound = message.direction === "outbound";
  switch (message.type) {
    case "image":
      return (
        <div className="flex flex-col gap-2">
          <ImageMedia messageId={message.id} alt={t("Imagem recebida")} />
          <LeituraDaIA message={message} />
        </div>
      );
    case "sticker":
      return <StickerMedia messageId={message.id} />;
    case "audio": {
      const pronto = message.media_derived_status === "ready";
      const transcricao = message.media_derived_text?.trim();
      const texto =
        pronto && transcricao && transcricao !== MARCADOR_NAO_LIDA ? transcricao : null;
      // O worker não grava "pending": a linha nasce com status null e só o
      // worker muda — terminou quando o status entra em DERIVACAO_TERMINADA
      // (ready/failed/skipped). Null portanto significa "ainda processando",
      // e é o único sinal que o balão tem: sem ele o atendente vê o player e
      // não sabe se vai existir texto (#2133).
      const terminou = DERIVACAO_TERMINADA.has(message.media_derived_status ?? "");
      // Mesmo critério do drain: só a mídia que a ingestão manda derivar
      // (recebida, ou enviada pelo celular), pela idade em `created_at` — nunca
      // `sent_at`, que no inbound é o relógio do aparelho.
      const pendente =
        !terminou &&
        (message.direction === "inbound" || message.sent_via === "external_device") &&
        agora - new Date(message.created_at).getTime() < TETO_AVISO_TRANSCREVENDO_MS;
      return (
        <div className="flex flex-col gap-2">
          <AudioPlayer messageId={message.id} isOutbound={isOutbound} mime={message.media_mime} />
          {texto ? (
            <>
              <span
                data-testid="rotulo-transcricao"
                className="text-[10px] uppercase tracking-wide opacity-70"
              >
                {t("Transcrição")}
              </span>
              <p
                data-testid="transcricao-de-audio"
                className="text-sm leading-relaxed opacity-80"
              >
                {texto}
              </p>
            </>
          ) : pendente ? (
            <p
              data-testid="transcricao-de-audio-pendente"
              className="text-sm leading-relaxed opacity-60"
            >
              {t("Transcrevendo…")}
            </p>
          ) : null}
          <LeituraDaIA message={message} />
        </div>
      );
    }
    case "video":
      return (
        <div className="flex flex-col gap-2">
          <VideoMedia messageId={message.id} />
          <LeituraDaIA message={message} />
        </div>
      );
    case "contact":
      return null;
    default:
      return (
        <div className="flex flex-col gap-2">
          <DocumentCard
            messageId={message.id}
            mime={message.media_mime}
            sizeBytes={message.media_size_bytes}
            storagePath={message.media_storage_path}
            isOutbound={isOutbound}
            fileName={nomeOriginalDoDocumento(message.metadata)}
          />
          <LeituraDaIA message={message} />
        </div>
      );
  }
}

/**
 * O que a IA fez com esta mídia (Bloco 6, passo 6.1) — para o atendente saber
 * em que a resposta dela se baseou.
 *
 * - Imagem, vídeo e documento lidos: a descrição que o `media-derive-worker`
 *   gerou, recolhida, e se o modelo VIU o arquivo ou só leu a descrição
 *   (`metadata.leitura_da_ia`, gravado pelo turno do agente). O áudio já
 *   mostra a transcrição acima; aqui ele só ganha o caso da falha.
 * - Não deu para ler (`failed`): o motivo gravado em
 *   `metadata.media_derived_motivo` — é o que diz "o áudio tem 12 min e foi
 *   para a equipe" em vez de um balão mudo.
 */
function LeituraDaIA({ message }: { message: Message }) {
  const t = useT();
  if (message.direction !== "inbound") return null;
  const meta = (message.metadata ?? {}) as Record<string, unknown>;
  const leitura = meta.leitura_da_ia as { modo?: unknown } | undefined;
  const modo = typeof leitura?.modo === "string" ? leitura.modo : null;

  if (message.media_derived_status === "failed") {
    const motivo = typeof meta.media_derived_motivo === "string" ? meta.media_derived_motivo : null;
    return (
      <p data-testid="midia-nao-lida-pela-ia" className="text-xs leading-relaxed opacity-70">
        {t("A IA não leu este arquivo")}
        {motivo ? `: ${motivo}` : ""}
      </p>
    );
  }

  if (message.type === "audio") return null;
  const descricao = message.media_derived_text?.trim();
  if (message.media_derived_status !== "ready" || !descricao || descricao === MARCADOR_NAO_LIDA) {
    return null;
  }
  return (
    <details data-testid="leitura-da-ia" className="text-xs leading-relaxed">
      <summary className="cursor-pointer opacity-70">
        {modo === "nativa"
          ? t("A IA viu o arquivo")
          : modo === "descricao"
            ? t("A IA leu pela descrição")
            : t("Descrição para a IA")}
      </summary>
      <p data-testid="descricao-da-midia" className="mt-1 whitespace-pre-line opacity-80">
        {descricao}
      </p>
    </details>
  );
}
