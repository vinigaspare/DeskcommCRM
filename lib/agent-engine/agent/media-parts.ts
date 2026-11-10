/**
 * Parte NATIVA de mídia para o turno (Onda 3, camada de aprimoramento).
 * Capability-gated: só emite image/file para provider+modelo conhecidos por
 * aceitá-los; caso contrário [] e o derivado textual (já no contexto) cobre.
 * Usa signed URL curta do bucket privado — o provider baixa, nunca base64.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { LeadContextMessage } from "@/lib/agent-engine/edge/crm/get-lead-context";
import { modelCapabilities } from "@/lib/agent-engine/edge/llm/capabilities";
import { visaoEmVigor } from "@/lib/ai/pontos/capacidade-em-vigor";
import { isMediaPathInOrganization } from "@/lib/messaging/media/upload-validation";
import type { Logger } from "../obs/logger";


/**
 * AI SDK v7: imagem E pdf vão como `file` part com `mediaType` (o antigo
 * `{type:'image', image}` foi DEPRECATED e o provider não o processa). `data`
 * são os BYTES inline (Buffer do Node), não uma URL: passar signed URL faria o
 * provider baixá-la pelo seu fetch CONTIDO (allowlist só do endpoint do vendor),
 * bloqueando o supabase.co — a imagem nunca chegava ao modelo. Baixamos os
 * bytes aqui (admin client) e mandamos direto.
 */
export type NativeMediaPart = { type: "file"; data: Buffer; mediaType: string };

export interface BuildNativeMediaPartsArgs {
  messages: LeadContextMessage[];
  provider: string;
  model: string;
  multimodalInput: boolean;
  admin: SupabaseClient;
  /**
   * Empresa do turno. O `admin` ignora a RLS do Storage: a linha é da empresa,
   * mas o objeto que ela aponta só é baixado se morar na pasta dela.
   */
  organizationId: string;
  /** Onde avisar que um caminho de fora da pasta da empresa foi recusado. */
  log?: Pick<Logger, "warn">;
  /** teto de mídias anexadas (default 1: só a inbound mais recente). */
  maxItems?: number;
}

/**
 * Caminho da última inbound, só se morar na pasta da empresa do turno. Fora
 * dela a mídia conta como indisponível: nem parte nativa, nem leitura gravada.
 */
function caminhoDaUltimaInbound(args: BuildNativeMediaPartsArgs): {
  mensagem: LeadContextMessage | undefined;
  caminho: string | null;
} {
  const mensagem = [...args.messages].reverse().find((m) => m.direction === "inbound");
  const caminho = mensagem?.media_storage_path ?? null;
  if (caminho && !isMediaPathInOrganization(caminho, args.organizationId)) {
    args.log?.warn("mídia do turno fora da pasta da empresa: não baixada", {
      motivo: "media_path_outside_organization",
    });
    return { mensagem, caminho: null };
  }
  return { mensagem, caminho };
}

export async function buildNativeMediaParts(args: BuildNativeMediaPartsArgs): Promise<NativeMediaPart[]> {
  return (await buildNativeMediaPartsComLeitura(args)).parts;
}

/**
 * COMO a IA leu a mídia do turno (Bloco 6, passo 6.1) — o que a conversa mostra
 * ao atendente. `nativa`: o arquivo foi junto para o modelo, além da descrição.
 * `descricao`: o modelo só recebeu o texto que o `media-derive-worker` gerou,
 * porque não enxerga esse tipo, não está com entrada multimodal ou o arquivo
 * não desceu. `transcricao`: áudio, que nunca vai nativo.
 */
export type ModoDeLeitura = "nativa" | "descricao" | "transcricao";

export interface LeituraDaMidia {
  storagePath: string;
  modo: ModoDeLeitura;
}

export async function buildNativeMediaPartsComLeitura(
  args: BuildNativeMediaPartsArgs,
): Promise<{ parts: NativeMediaPart[]; leitura: LeituraDaMidia | null }> {
  const { mensagem: latestInbound, caminho: path } = caminhoDaUltimaInbound(args);
  const leituraSemParte = (): LeituraDaMidia | null =>
    path && latestInbound
      ? { storagePath: path, modo: latestInbound.type === "audio" ? "transcricao" : "descricao" }
      : null;
  if (!path) return { parts: [], leitura: null };
  const parts = await partesNativas(args, latestInbound!, path);
  return { parts, leitura: parts.length > 0 ? { storagePath: path, modo: "nativa" } : leituraSemParte() };
}

/**
 * Grava na mensagem como a IA a leu, em `metadata.leitura_da_ia`. Melhor
 * esforço: é o que a conversa mostra ao atendente, e uma falha aqui não pode
 * derrubar o turno que já tem a resposta.
 */
export async function registrarLeituraDaMidia(
  admin: SupabaseClient,
  entrada: { organizationId: string; leitura: LeituraDaMidia; provider: string; model: string; em: Date },
): Promise<void> {
  try {
    const { data } = await admin
      .from("messages")
      .select("id, metadata")
      .eq("organization_id", entrada.organizationId)
      .eq("media_storage_path", entrada.leitura.storagePath)
      .eq("direction", "inbound")
      .limit(1)
      .maybeSingle();
    const linha = data as { id: string; metadata: Record<string, unknown> | null } | null;
    if (!linha) return;
    await admin
      .from("messages")
      .update({
        metadata: {
          ...(linha.metadata ?? {}),
          leitura_da_ia: {
            modo: entrada.leitura.modo,
            provider: entrada.provider,
            model: entrada.model,
            em: entrada.em.toISOString(),
          },
        },
      })
      .eq("id", linha.id)
      .eq("organization_id", entrada.organizationId);
  } catch {
    // Ver o cabeçalho: o registro é acessório.
  }
}

async function partesNativas(
  args: BuildNativeMediaPartsArgs,
  latestInbound: LeadContextMessage,
  caminho: string,
): Promise<NativeMediaPart[]> {
  if (!args.multimodalInput) return [];
  // ⚠️ A imagem NÃO pergunta ao registro direto. Num roteador (openrouter) o
  // registro responde pelo prefixo do fabricante — `openai/gpt-3.5-turbo` casa
  // `openai/` e o registro afirma que enxerga, quando não enxerga. Anexar a
  // parte nativa ali manda bytes que o provedor recusa, e o custo é o turno,
  // não um aviso. `visaoEmVigor` deixa o catálogo (sincronizado das
  // modalidades que a própria OpenRouter declara) decidir nesse caso, e só
  // nesse — no provedor direto ele nem toca o banco.
  //
  // O PDF continua no registro: o catálogo não tem coluna de PDF, então não há
  // medida para preferir ao palpite.
  //
  // ⚠️ A consulta é escrita aqui, e no worker também, em vez de morar num helper
  // compartilhado: casar o client do Supabase contra a interface estreita de um
  // helper faz o checador estourar em TS2589 ("type instantiation is excessively
  // deep") — é o parser de colunas do PostgREST, não incompatibilidade real. E
  // ele estoura de forma DESIGUAL: `tsc --noEmit` passava e o `next build`
  // reprovava, no mesmo arquivo e na mesma linha. O que precisava ser único é a
  // REGRA, e ela é: `visaoEmVigor` decide aqui e em `media-derive-worker.ts`.
  const catalogo = async (): Promise<boolean | null> => {
    const { data } = await args.admin
      .from("ai_models")
      .select("supports_vision")
      .eq("provider", args.provider)
      .eq("model_id", args.model)
      .is("deprecated_at", null)
      .maybeSingle();
    return (data?.supports_vision as boolean | null) ?? null;
  };
  const caps = {
    image: (await visaoEmVigor({ provider: args.provider, modelId: args.model, catalogo })).enxerga,
    pdf: modelCapabilities(args.provider, args.model).pdf,
  };
  if (!caps.image && !caps.pdf) return [];

  const maxItems = args.maxItems ?? 1;
  // Gate é "o turno atual tem mídia", não "existe mídia recente no histórico" — senão
  // uma imagem enviada 3 mensagens atrás seria re-anexada (e re-cobrada da visão) em
  // todo turno de texto seguinte. Acha a última inbound (qualquer tipo); só vira
  // candidata se ELA MESMA carrega mídia. WhatsApp = 1 mídia/msg, então isso já é
  // no máximo 1 item — maxItems fica só como teto declarado na assinatura.
  // A última inbound e o caminho dela já vêm conferidos contra a pasta da
  // empresa (`caminhoDaUltimaInbound`): só chega aqui caminho que é dela.
  const candidates = [latestInbound].slice(0, maxItems);
  // A retenção (migration 0557, #1534) anula `media_storage_path` E `media_url`
  // ao expirar, então quem expirou nem entra em `candidates` — o download abaixo
  // é inalcançável para mídia podada. O comentário fica porque a guarda é
  // ESTRUTURAL (coluna nula), não uma checagem que alguém possa esquecer.

  const parts: NativeMediaPart[] = [];
  // ponytail: esta camada é aprimoramento, não caminho crítico — o derivado textual
  // (já embutido no contexto via LeadContextMessage) é o fallback universal. Uma
  // exceção aqui NUNCA pode abortar o turno inteiro, então falha vira "pula o item"
  // (try interno) ou, no limite, "devolve o que já juntou" (try externo).
  try {
    for (const m of candidates) {
      try {
        const mime = (m.media_mime ?? "").split(";")[0]!.trim().toLowerCase();
        const isImage = m.type === "image" && mime.startsWith("image/") && caps.image;
        const isPdf = m.type === "document" && mime === "application/pdf" && caps.pdf;
        if (!isImage && !isPdf) continue;

        const dl = await args.admin.storage.from("whatsapp-media").download(caminho);
        if (dl.error || !dl.data) continue;
        // Buffer do Node (não Uint8Array cru) — mesmo shape que o derive worker usa
        // com sucesso; alguns adapters do AI SDK tratam Buffer e Uint8Array diferente.
        const bytes = Buffer.from(await dl.data.arrayBuffer());
        // file part com mediaType p/ imagem e pdf; bytes inline (sem URL p/ o provider baixar).
        parts.push({ type: "file", data: bytes, mediaType: isImage ? mime : "application/pdf" });
      } catch {
        continue;
      }
    }
  } catch {
    return parts;
  }
  return parts;
}
