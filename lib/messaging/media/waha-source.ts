/**
 * MediaSource do WAHA: baixa o binário hospedado pelo container WAHA.
 *
 * A URL anunciada no webhook NÃO é confiável nem correta: o HMAC é
 * best-effort (payload forjado é possível) e o WAHA anuncia seu endereço
 * INTERNO (ex.: localhost:3000 dentro do container, mapeado p/ 3030 no
 * host). Por isso o fetch é SEMPRE reconstruído sobre WAHA_API_BASE_URL,
 * aproveitando apenas path+query da URL anunciada. A futura MetaMediaSource
 * implementa a mesma assinatura baixando via media_id + Graph API.
 *
 * Descartar o host não basta sozinho, e por isso há três conferências antes de
 * a chave do WAHA sair:
 *
 *   1. O endereço montado tem a MESMA origem da base. Um caminho que começa
 *      com `//` é, pela regra de URL, um endereço relativo ao esquema: ele troca
 *      o host. A comparação de origem recusa isso em vez de confiar na forma.
 *   2. O caminho é o da rota de arquivos do WAHA (`/api/files/...`), que é como
 *      ele anuncia mídia. A chave abre a API inteira do contêiner, que serve
 *      todas as empresas da instalação; a mídia só precisa daquela rota.
 *   3. Quando o caminho traz a sessão (`/api/files/<sessão>/<arquivo>`), ela é
 *      a sessão da própria mensagem. O formato antigo, sem a pasta da sessão,
 *      segue aceito.
 *
 * Fora disso, recusa sem chamar o WAHA.
 */
import {
  MAX_MEDIA_BYTES,
  MediaTooLargeError,
  type FetchedMedia,
} from "@/lib/messaging/media/types";

const FETCH_TIMEOUT_MS = 30_000;

/** A rota de arquivos do WAHA, a única que a mídia precisa. */
const ROTA_DE_ARQUIVOS = "/api/files/";

/**
 * Os segmentos depois de `/api/files/`, quando o caminho é de arquivo e nada
 * nele pode ser lido como outra pasta pelo servidor; `null` quando não é.
 */
function segmentosDoArquivo(pathname: string): string[] | null {
  if (!pathname.startsWith(ROTA_DE_ARQUIVOS)) return null;
  const segmentos = pathname.slice(ROTA_DE_ARQUIVOS.length).split("/");
  if (segmentos.length < 1 || segmentos.length > 2) return null;
  for (const s of segmentos) {
    if (!s || s === "." || s === "..") return null;
    // Barra e contrabarra codificadas viram separador em muito servidor.
    if (/%2f|%5c|\\/i.test(s)) return null;
  }
  return segmentos;
}

/** O nome da pasta como texto; escape malformado não é nome de sessão nenhuma. */
function pastaDaSessao(segmento: string): string | null {
  try {
    return decodeURIComponent(segmento);
  } catch {
    return null;
  }
}

export async function fetchWahaMedia(
  mediaUrl: string,
  hintMime?: string | null,
  sessao?: string | null,
): Promise<FetchedMedia> {
  const base = process.env.WAHA_API_BASE_URL;
  let url: URL;
  let origemDaBase: string;
  try {
    const advertised = new URL(mediaUrl);
    const baseUrl = new URL(base ?? "");
    origemDaBase = baseUrl.origin;
    // Host/porta descartados: só path+query sobrevivem, resolvidos na base.
    url = new URL(advertised.pathname + advertised.search, baseUrl);
  } catch {
    throw new Error("waha_media_untrusted_host");
  }
  if (url.origin !== origemDaBase) throw new Error("waha_media_untrusted_host");

  const segmentos = segmentosDoArquivo(url.pathname);
  if (!segmentos) throw new Error("waha_media_untrusted_path");
  if (segmentos.length === 2 && sessao && pastaDaSessao(segmentos[0]!) !== sessao) {
    throw new Error("waha_media_untrusted_path");
  }

  const apiKey = process.env.WAHA_API_KEY;
  const res = await fetch(url.toString(), {
    headers: apiKey ? { "X-Api-Key": apiKey } : {},
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`waha_media_${res.status}`);

  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_MEDIA_BYTES) throw new MediaTooLargeError();

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.byteLength > MAX_MEDIA_BYTES) throw new MediaTooLargeError();

  const mime = res.headers.get("content-type") || hintMime || "application/octet-stream";
  return { buffer, mime };
}
