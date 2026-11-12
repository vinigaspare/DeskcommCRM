/**
 * NAUTILUS (6.6, Fase A): os avisos do webhook da API4COM (`channel-answer` e
 * `channel-hangup`, versão v1.8) gravados na ligação da IA.
 *
 * A API4COM não assina o aviso. Quem autentica é o segredo no caminho da URL
 * (a rota confere antes de chegar aqui). A linha é achada pelos ids que NÓS
 * pusemos no `metadata` do `POST /calls`, e só vale linha que saiu pela
 * API4COM (`metadata.api4com.pedida_em`): um id solto não acha ligação de
 * outra origem.
 *
 * O mesmo aviso chega mais de uma vez (uma repetição ~1 min depois): cada
 * `eventType:id` aplicado fica em `metadata.api4com.avisos` e o repetido é
 * ignorado.
 *
 * Na ligação que uma pessoa fez pelo CRM (`handled_by = 'human'`), o aviso
 * também fecha a linha: `refletirAvisoNaLigacaoHumana`.
 *
 * O `channel-answer` é o sinal que o agente de voz espera para abrir a voz da
 * OpenAI (`metadata.api4com.atendida_em`): o 200 do `POST /calls` volta quando
 * o RAMAL atende, com o destino ainda tocando.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { refletirAvisoNaLigacaoHumana } from "./ligacao-humana";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

const textoOuNulo = z.string().nullish();

export const avisoDaApi4comSchema = z.object({
  version: z.string().optional(),
  eventType: z.enum(["channel-answer", "channel-hangup"]),
  id: z.string().min(1).max(200),
  direction: z.string().optional(),
  startedAt: textoOuNulo,
  answeredAt: textoOuNulo,
  endedAt: textoOuNulo,
  duration: z.coerce.number().nullish(),
  hangupCause: textoOuNulo,
  hangupCauseCode: z.union([z.string(), z.number()]).nullish(),
  recordUrl: textoOuNulo,
  metadata: z
    .object({
      gateway: z.string().optional(),
      empresa: z.string().uuid().optional(),
      ligacao: z.string().uuid().optional(),
    })
    .passthrough()
    .nullish(),
});

export type AvisoDaApi4com = z.infer<typeof avisoDaApi4comSchema>;

export type DesfechoDoAviso = "aplicado" | "repetido" | "outro_gateway" | "sem_ligacao";

export interface Api4comNaLigacao {
  pedida_em?: string;
  id?: string;
  avisos?: string[];
  atendida_em?: string;
  aviso_atendida?: string | null;
  fim?: {
    inicio: string | null;
    atendida: string | null;
    terminou: string | null;
    duracao_s: number | null;
    causa: string | null;
    causa_codigo: string | null;
  };
  gravacao?: string | null;
  id_do_aviso?: string;
  preco?: { call_price: number | null; minute_price: number | null; lido_em: string };
}

export function lerApi4comDaLigacao(metadata: unknown): Api4comNaLigacao | null {
  const m = (metadata as { api4com?: unknown } | null)?.api4com;
  return m && typeof m === "object" ? (m as Api4comNaLigacao) : null;
}

/**
 * O `metadata` da ligação também é escrito pelo agente de voz (a conclusão, o
 * id do pedido), sempre lendo antes de escrever. Sem uma função no banco que
 * junte as duas escritas, a última pode apagar a outra: por isso o aviso
 * confere depois de gravar e grava de novo se a marca dele sumiu.
 */
export async function aplicarAvisoDaApi4com(
  admin: Admin,
  aviso: AvisoDaApi4com,
  ctx: { gateway: string; agora: Date },
): Promise<DesfechoDoAviso> {
  const meta = aviso.metadata ?? {};
  if (meta.gateway !== ctx.gateway) return "outro_gateway";
  if (!meta.empresa || !meta.ligacao) return "sem_ligacao";

  let desfecho: DesfechoDoAviso = "repetido";
  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    const rodada = await aplicarUmaVez(admin, aviso, meta.empresa, meta.ligacao, ctx.agora);
    if (rodada !== "aplicado") {
      if (tentativa === 0) return rodada;
      break;
    }
    desfecho = "aplicado";
  }
  // A ligação feita por pessoa fecha aqui; a da IA, pelo agente de voz.
  await refletirAvisoNaLigacaoHumana(admin, aviso, { empresa: meta.empresa, ligacao: meta.ligacao }, ctx.agora);
  return desfecho;
}

async function aplicarUmaVez(
  admin: Admin,
  aviso: AvisoDaApi4com,
  empresa: string,
  ligacao: string,
  agora: Date,
): Promise<DesfechoDoAviso> {
  const meta = { empresa, ligacao };
  const ctx = { agora };
  const { data: linha, error } = await admin
    .from("voice_calls")
    .select("id, metadata")
    .eq("id", meta.ligacao)
    .eq("organization_id", meta.empresa)
    .maybeSingle();
  if (error) throw new Error(`aviso da API4COM: ${error.message}`);
  const atual = lerApi4comDaLigacao(linha?.metadata);
  if (!linha || !atual?.pedida_em) return "sem_ligacao";

  const chave = `${aviso.eventType}:${aviso.id}`;
  if ((atual.avisos ?? []).includes(chave)) return "repetido";

  const novo: Api4comNaLigacao = { ...atual, avisos: [...(atual.avisos ?? []), chave], id_do_aviso: aviso.id };
  if (aviso.eventType === "channel-answer") {
    novo.atendida_em = atual.atendida_em ?? ctx.agora.toISOString();
    novo.aviso_atendida = aviso.startedAt ?? null;
  } else {
    novo.fim = {
      inicio: aviso.startedAt ?? null,
      atendida: aviso.answeredAt ?? null,
      terminou: aviso.endedAt ?? null,
      duracao_s: aviso.duration ?? null,
      causa: aviso.hangupCause ?? null,
      causa_codigo: aviso.hangupCauseCode == null ? null : String(aviso.hangupCauseCode),
    };
    // A gravação só tem áudio quando houve atendimento, e pode levar minutos.
    novo.gravacao = aviso.recordUrl ?? null;
  }

  const { error: erroUpdate } = await admin
    .from("voice_calls")
    .update({ metadata: { ...((linha.metadata as Record<string, unknown> | null) ?? {}), api4com: novo } })
    .eq("id", linha.id)
    .eq("organization_id", meta.empresa);
  if (erroUpdate) throw new Error(`aviso da API4COM: ${erroUpdate.message}`);
  return "aplicado";
}
