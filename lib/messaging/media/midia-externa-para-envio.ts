/**
 * A MÍDIA DE ENDEREÇO EXTERNO SAI PELO NOSSO STORAGE, NUNCA PELO ENDEREÇO.
 *
 * Um envio com `media_url` (API pública, MCP, automação) entregava o endereço ao
 * gateway do canal, que o baixava de dentro da rede do servidor e seguia
 * redirecionamento sem guarda nenhuma. Agora quem baixa é o servidor, por
 * `buscarMidiaExterna` (cada salto julgado, teto de bytes e prazo); o arquivo
 * sobe para `whatsapp-media` no caminho canônico da mensagem
 * (`{org}/{conversa}/{mensagem}.{ext}`, o mesmo do worker de persistência), a
 * linha passa a apontar para ele, e o canal recebe a URL ASSINADA desse objeto.
 *
 * Por ser o caminho canônico e ficar gravado em `messages.media_storage_path`,
 * a poda de mídia (`fn_enfileirar_midia_vencida`) alcança o arquivo pela idade
 * da mensagem; se a gravação do ponteiro falhar, o arquivo fica sem referência
 * na pasta da conversa e a mesma função o recolhe como órfão depois de um dia.
 *
 * A única exceção é a URL que o próprio Storage desta instalação assinou: ela já
 * é o objeto nosso, e baixá-la para subir de novo só gastaria cota.
 *
 * Falha não cai na URL externa: a busca recusada vira erro com motivo, e a
 * mensagem é marcada como falha por quem chama.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { storagePathFor } from "@/lib/messaging/media/types";
import { kindFromMime } from "@/lib/messaging/media/upload-validation";
import { buscarMidiaExterna, ehUrlAssinadaDoProprioStorage } from "@/lib/messaging/media/url-de-midia-externa";

/** Quanto vale a URL assinada entregue ao canal: o mesmo do envio por `media_storage_path`. */
const VALIDADE_DA_URL_ASSINADA_S = 600;

export interface MidiaParaEnvio {
  /** O que o canal recebe: a URL assinada do nosso Storage. */
  url: string;
  mime: string;
  /** `null` quando a URL já era do nosso Storage e nada foi baixado. */
  caminho: string | null;
}

/** O motivo que vai para `error_message`, legível por quem abre a mensagem. */
function motivoDaFalha(erro: unknown): string {
  const texto = erro instanceof Error ? erro.message : String(erro);
  if (texto.startsWith("unsafe_url")) {
    return `midia_externa_recusada: o endereço da mídia, ou um redirecionamento dele, aponta para um destino que o servidor não acessa (${texto}). Nada foi enviado.`;
  }
  if (erro instanceof Error && erro.name === "MediaTooLargeError") {
    return "midia_externa_recusada: o arquivo passa do limite de 50 MB. Nada foi enviado.";
  }
  return `midia_externa_indisponivel: não consegui baixar a mídia do endereço informado (${texto.slice(0, 200)}). Nada foi enviado.`;
}

export async function prepararMidiaExternaParaEnvio(args: {
  admin: SupabaseClient;
  organizationId: string;
  conversationId: string;
  messageId: string;
  url: string;
  mimeDeclarado: string | null;
}): Promise<MidiaParaEnvio> {
  const { admin, organizationId, conversationId, messageId, url } = args;

  let doProprioStorage = false;
  try {
    doProprioStorage = ehUrlAssinadaDoProprioStorage(new URL(url));
  } catch {
    // Endereço inválido: a busca abaixo recusa com o motivo certo.
  }
  if (doProprioStorage) {
    return { url, mime: args.mimeDeclarado ?? "application/octet-stream", caminho: null };
  }

  let baixada;
  try {
    baixada = await buscarMidiaExterna(url);
  } catch (erro) {
    const motivo = motivoDaFalha(erro);
    logger.warn("[envio] mídia externa não baixada; a mensagem falha sem entregar o endereço ao canal", {
      organization_id: organizationId,
      message_id: messageId,
      motivo: motivo.split(":")[0],
    });
    throw new Error(motivo);
  }

  // O tipo DECLARADO no envio manda (é o que o canal usa para escolher imagem,
  // vídeo ou documento); sem ele, o da resposta. Tipo fora da lista que o upload
  // aceita vira binário: o objeto não é servido do nosso domínio como página.
  const bruto = args.mimeDeclarado ?? baixada.mime ?? "application/octet-stream";
  const mime = kindFromMime(bruto) ? bruto : "application/octet-stream";
  const caminho = storagePathFor(organizationId, conversationId, messageId, mime);

  const { error: erroDoUpload } = await admin.storage
    .from("whatsapp-media")
    .upload(caminho, baixada.buffer, { contentType: mime, upsert: true });
  if (erroDoUpload) throw new Error(`storage_upload_failed: ${erroDoUpload.message}`);

  // O ponteiro na linha é o que leva a poda por idade até o arquivo, e o que
  // faz a tela abrir a mídia pelo nosso Storage. Pelo servidor: a sessão não
  // troca mídia de mensagem que já existe (migration 9947).
  const { error: erroDoPonteiro } = await admin
    .from("messages")
    .update({ media_storage_path: caminho, media_mime: mime, media_size_bytes: baixada.buffer.byteLength })
    .eq("organization_id", organizationId)
    .eq("id", messageId);
  if (erroDoPonteiro) {
    // O arquivo segue na pasta da conversa sem referência: a poda o recolhe
    // como órfão. O envio continua, porque o objeto existe.
    logger.warn("[envio] mídia externa guardada, mas o ponteiro na mensagem não gravou", {
      organization_id: organizationId,
      message_id: messageId,
      detalhe: erroDoPonteiro.message,
    });
  }

  const { data: assinada, error: erroDaAssinatura } = await admin.storage
    .from("whatsapp-media")
    .createSignedUrl(caminho, VALIDADE_DA_URL_ASSINADA_S);
  if (erroDaAssinatura || !assinada?.signedUrl) {
    throw new Error(`storage_sign_failed: ${erroDaAssinatura?.message ?? "no_url"}`);
  }
  return { url: assinada.signedUrl, mime, caminho };
}
