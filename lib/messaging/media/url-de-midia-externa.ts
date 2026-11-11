/**
 * Guarda anti-SSRF do envio de mídia por `media_url`.
 *
 * Quem baixa o arquivo é o gateway de mensageria, de DENTRO da rede do
 * servidor: uma `media_url` apontando para 169.254.169.254 ou para um serviço
 * do compose faria o gateway buscar o endereço interno e entregar o conteúdo
 * ao contato. `media_url` chega pela API pública e pelas ferramentas MCP, então
 * não há "chamador confiável" a presumir.
 *
 * Uma exceção, e só uma: a URL ASSINADA pelo próprio Storage desta instalação
 * (`<NEXT_PUBLIC_SUPABASE_URL>/storage/v1/object/sign/…`). Assinar exige a
 * service role, então quem a tem recebeu-a do servidor; e ela é, por
 * construção, o endereço que o gateway já baixa no caminho de
 * `media_storage_path`. É por ela que sai o PDF da proposta — que num
 * self-host em `http://` ou em rede local nunca passaria na guarda externa.
 */
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";
import { assertDestinoResolvidoSeguro } from "@/lib/automation/outbound-ip";
import { env } from "@/lib/env";
import { MAX_MEDIA_BYTES, MediaTooLargeError } from "@/lib/messaging/media/types";

export function ehUrlAssinadaDoProprioStorage(url: URL): boolean {
  let base: URL;
  try {
    base = new URL(env.NEXT_PUBLIC_SUPABASE_URL);
  } catch {
    return false;
  }
  // `new URL` já normalizou `..`: `/storage/v1/object/sign/../../rest` não
  // chega aqui com o prefixo.
  return url.origin === base.origin && url.pathname.startsWith("/storage/v1/object/sign/");
}

/** Lança `unsafe_url:*` quando a URL não pode ser entregue ao gateway. */
export async function assertUrlDeMidiaSegura(bruta: string): Promise<void> {
  let url: URL;
  try {
    url = new URL(bruta);
  } catch {
    throw new Error("unsafe_url:invalid");
  }
  if (ehUrlAssinadaDoProprioStorage(url)) return;
  assertSafeOutboundUrl(bruta);
  await assertDestinoResolvidoSeguro(url.hostname);
}

/** Teto de saltos de redirecionamento, o mesmo do `fetch` padrão (20) cortado ao que mídia usa. */
const MAX_SALTOS = 5;
/** Prazo total da busca, somando todos os saltos e o corpo. */
const PRAZO_PADRAO_MS = 20_000;

export interface OpcoesDaBuscaDeMidia {
  /** Teto de bytes do corpo. Padrão: o do bucket de mídia. */
  maxBytes?: number;
  /** Prazo total, somando saltos e corpo. */
  prazoMs?: number;
  /**
   * Cabeçalhos por salto. É por salto, e não fixo, porque uma credencial só pode
   * acompanhar o pedido ao destino a que ela pertence: um redirecionamento para
   * outra origem não a leva junto.
   */
  cabecalhosPara?: (url: URL) => Record<string, string>;
}

export interface MidiaBaixada {
  buffer: Buffer;
  /** O `content-type` da resposta final, sem parâmetros. `null` quando ausente. */
  mime: string | null;
  /** O endereço que de fato entregou o corpo. */
  url: string;
}

/** Lê o corpo até o teto. Passou do teto, cancela a leitura e recusa. */
async function lerComTeto(res: Response, maxBytes: number): Promise<Buffer> {
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new MediaTooLargeError();
  }
  const leitor = res.body?.getReader();
  if (!leitor) return Buffer.alloc(0);
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await leitor.cancel().catch(() => {});
        throw new MediaTooLargeError();
      }
      partes.push(value);
    }
  } finally {
    leitor.releaseLock();
  }
  return Buffer.concat(partes);
}

/**
 * Baixa uma mídia de um endereço que veio de fora (a API pública, o MCP, o
 * payload de um provedor), do jeito que a guarda acima pressupõe: CADA salto é
 * julgado. O redirecionamento é seguido à mão (`redirect: "manual"`), e o novo
 * endereço passa pela mesma guarda antes do próximo pedido, porque um endereço
 * público que responde 302 para a rede interna furaria uma guarda que só olhou o
 * primeiro. Há teto de bytes, lido em fluxo e não depois de tudo na memória, e
 * prazo total para a busca inteira.
 */
export async function buscarMidiaExterna(
  bruta: string,
  opcoes: OpcoesDaBuscaDeMidia = {},
): Promise<MidiaBaixada> {
  const maxBytes = opcoes.maxBytes ?? MAX_MEDIA_BYTES;
  const sinal = AbortSignal.timeout(opcoes.prazoMs ?? PRAZO_PADRAO_MS);
  let atual = bruta;
  for (let salto = 0; salto <= MAX_SALTOS; salto++) {
    await assertUrlDeMidiaSegura(atual);
    const url = new URL(atual);
    const res = await fetch(url, {
      redirect: "manual",
      signal: sinal,
      headers: opcoes.cabecalhosPara?.(url) ?? {},
    });
    if (res.status >= 300 && res.status < 400) {
      const proximo = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!proximo) throw new Error("media_fetch_failed: redirecionamento sem destino");
      atual = new URL(proximo, url).toString();
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`media_fetch_failed: ${res.status} ${res.statusText}`.trim());
    }
    const buffer = await lerComTeto(res, maxBytes);
    const mime = res.headers.get("content-type")?.split(";")[0]?.trim() || null;
    return { buffer, mime, url: atual };
  }
  throw new Error("unsafe_url:too_many_redirects");
}
