/**
 * Os cabeçalhos da mídia que sai da NOSSA origem, antes de o worker persistir.
 *
 * Persistida, a mídia sai por URL assinada do Storage, em outra origem. Até lá,
 * `GET /api/v1/messages/[id]/media` devolve os bytes do canal na origem do CRM,
 * onde o cookie da sessão vale. O tipo desses bytes vem de fora (o cabeçalho
 * do provedor ou a dica do payload), e um tipo que o navegador renderiza como
 * documento (HTML, SVG, XML) rodaria script com a sessão de quem abrisse o
 * cartão. A regra é a mesma da rota irmã do chat da equipe
 * (`app/api/v1/chat-da-equipe/mensagens/[id]/anexos/[n]/route.ts`):
 *
 *   · abre no navegador só tipo passivo: imagem raster, áudio, vídeo e PDF;
 *   · todo o resto sai `application/octet-stream`, sempre como download;
 *   · `nosniff` em qualquer caso, e `Content-Security-Policy: sandbox` em tudo
 *     menos o PDF, para o navegador não adivinhar outro tipo e, se ainda assim
 *     abrir o arquivo como página, abrir sem script e numa origem opaca.
 */
import { cabecalhoDeDownload } from "@/lib/messaging/media/download-com-nome";

/** Imagem que o navegador desenha como pixels, nunca como documento (SVG fica de fora). */
const IMAGENS_RASTER = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/heic",
  "image/heif",
]);

/** Fora de `audio/*` e `video/*`, os dois tipos passivos que o canal anuncia. */
const OUTROS_PASSIVOS = new Set([
  "application/pdf",
  // O WAHA anuncia vídeo do WhatsApp assim (ver `MIME_EXT` em `types.ts`).
  "application/mp4",
]);

const SUBTIPO = /^[a-z0-9][a-z0-9.+-]*$/;

/**
 * O tipo, sem parâmetros e em minúsculas, quando ele pode abrir no navegador;
 * `null` quando tem de virar download.
 */
export function tipoPassivo(mime: string | null | undefined): string | null {
  const base = (mime ?? "").split(";")[0]!.trim().toLowerCase();
  const [tipo, subtipo, ...resto] = base.split("/");
  if (!tipo || !subtipo || resto.length > 0 || !SUBTIPO.test(subtipo)) return null;
  if (tipo === "audio" || tipo === "video") return base;
  if (IMAGENS_RASTER.has(base) || OUTROS_PASSIVOS.has(base)) return base;
  return null;
}

/**
 * Os cabeçalhos de tipo e de forma de entrega da resposta.
 *
 * `nomeDoArquivo` só chega quando o pedido foi download (`?baixar=1`) e há nome
 * original guardado; aí o nome vai no `Content-Disposition`, como antes.
 */
export function cabecalhosDaMidiaDoCanal(
  mime: string | null | undefined,
  nomeDoArquivo: string | null,
): Record<string, string> {
  const passivo = tipoPassivo(mime);
  const disposicao = nomeDoArquivo
    ? cabecalhoDeDownload(nomeDoArquivo)
    : passivo
      ? "inline"
      : "attachment";
  return {
    "Content-Type": passivo ?? "application/octet-stream",
    "Content-Disposition": disposicao,
    "X-Content-Type-Options": "nosniff",
    // O PDF fica sem `sandbox`: o Chrome recusa abrir o visualizador de PDF numa
    // página em sandbox, e o PDF aberto inline (tipo fixo, `nosniff`) não roda
    // script na origem do CRM. Todo o resto leva.
    ...(passivo === "application/pdf" ? {} : { "Content-Security-Policy": "sandbox" }),
  };
}
