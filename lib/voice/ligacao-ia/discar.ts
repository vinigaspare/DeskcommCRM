/**
 * NAUTILUS (6.6): a fila de ligações da IA, rodada pelo agente de voz.
 *
 * Roda a cada poucos segundos dentro de `workers/voice-agent`. Para cada
 * ligação vencida: toma posse (`starting` → `ringing`, só uma vez), confere a
 * regra de novo, confere o horário e disca. Fora do horário volta para a fila
 * com a próxima abertura; recusada pela regra termina como `ia_recusada`, com o
 * motivo gravado para a tela de Chamadas mostrar.
 *
 * `originar` é injetado: o worker passa o `originateCall` do ARI e o teste passa
 * um dublê.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { FORMATO_DO_CANAL } from "@/lib/voip/discagem";

import { dentroDoHorario, proximoHorarioPermitido } from "./horario";
import { lerMetadadoDaLigacaoIa, type MetadadoDaLigacaoIa } from "./missao";
import { carregarContextoParaLigar, decidirSePodeLigar } from "./pode-ligar";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export const END_REASON_IA_RECUSADA = "ia_recusada";

export interface PedidoDeOriginar {
  toNumber: string;
  trunkEndpoint: string;
  channelId: string;
  callerLabel: string;
  fromNumber?: string;
  /** A linha em `voice_calls`: a discagem pela API4COM leva estes ids no `metadata`. */
  ligacaoId: string;
  organizationId: string;
  leadId: string;
}

export interface ResumoDaFila {
  examinadas: number;
  discadas: number;
  adiadas: number;
  recusadas: number;
  falharam: number;
}

interface LinhaDaFila {
  id: string;
  organization_id: string;
  lead_id: string | null;
  asterisk_channel_id: string;
  metadata: Record<string, unknown> | null;
}

function comMetadado(metadata: Record<string, unknown> | null, parcial: Partial<MetadadoDaLigacaoIa>) {
  const atual = (metadata?.ligacao_ia as Record<string, unknown> | undefined) ?? {};
  return { ...(metadata ?? {}), ligacao_ia: { ...atual, ...parcial } };
}

export async function rodarFilaDaLigacaoIa(
  admin: Admin,
  deps: {
    originar: (p: PedidoDeOriginar) => Promise<unknown>;
    agora: Date;
    fromNumber?: string;
    limite?: number;
    /**
     * Quais empresas esta rodada atende. A ligação pela ElevenLabs roda num cron
     * (`so`) e a ponte própria no agente de voz (`exceto`): cada empresa tem um
     * dono só, e nenhuma linha é discada pelos dois.
     */
    organizacoes?: { so?: readonly string[]; exceto?: readonly string[] };
  },
): Promise<ResumoDaFila> {
  const resumo: ResumoDaFila = { examinadas: 0, discadas: 0, adiadas: 0, recusadas: 0, falharam: 0 };
  if (deps.organizacoes?.so && deps.organizacoes.so.length === 0) return resumo;
  let consulta = admin
    .from("voice_calls")
    .select("id, organization_id, lead_id, asterisk_channel_id, metadata")
    .eq("provider", "sip")
    .eq("handled_by", "ai")
    .eq("direction", "outbound")
    .eq("status", "starting")
    .lte("started_at", deps.agora.toISOString());
  if (deps.organizacoes?.so) consulta = consulta.in("organization_id", [...deps.organizacoes.so]);
  if (deps.organizacoes?.exceto?.length) {
    consulta = consulta.not("organization_id", "in", `(${deps.organizacoes.exceto.join(",")})`);
  }
  const { data, error } = await consulta.order("started_at", { ascending: true }).limit(deps.limite ?? 5);
  if (error) throw new Error(`fila da ligação da IA: ${error.message}`);

  for (const linha of (data ?? []) as LinhaDaFila[]) {
    // Posse: só quem trocar `starting` por `ringing` disca. Dois workers (ou
    // duas rodadas sobrepostas) nunca ligam duas vezes para a mesma pessoa.
    const { data: tomada } = await admin
      .from("voice_calls")
      .update({ status: "ringing" })
      .eq("id", linha.id)
      .eq("status", "starting")
      .select("id")
      .maybeSingle();
    if (!tomada) continue;
    resumo.examinadas += 1;

    const meta = lerMetadadoDaLigacaoIa(linha.metadata);
    const encerrar = async (endReason: string, parcial: Partial<MetadadoDaLigacaoIa>) => {
      const agora = deps.agora.toISOString();
      await admin
        .from("voice_calls")
        .update({
          status: "ended",
          end_reason: endReason,
          ended_at: agora,
          metadata: comMetadado(linha.metadata, { ...parcial, concluida_em: agora }),
        })
        .eq("id", linha.id);
    };

    // O canal vira o `AUDIOSOCKET_UUID` do dialplan. Fora do formato a linha
    // não é discada: termina como falha (o banco já recusa gravar outro
    // formato, migration 9961; isto cobre o que passar antes dela).
    if (!FORMATO_DO_CANAL.test(linha.asterisk_channel_id ?? "")) {
      await encerrar("failed", { resultado: "falhou" });
      resumo.falharam += 1;
      continue;
    }

    if (!meta || !linha.lead_id) {
      await encerrar(END_REASON_IA_RECUSADA, { resultado: "recusada", motivo_da_recusa: "sem_negocio" });
      resumo.recusadas += 1;
      continue;
    }

    const ctx = await carregarContextoParaLigar(admin, linha.organization_id, linha.lead_id, deps.agora, {
      ignorarLigacaoId: linha.id,
    });
    const decisao = decidirSePodeLigar(ctx.fatos);
    if (!decisao.ok) {
      await encerrar(END_REASON_IA_RECUSADA, { resultado: "recusada", motivo_da_recusa: decisao.motivo });
      resumo.recusadas += 1;
      continue;
    }

    if (!dentroDoHorario(deps.agora, ctx.fuso, ctx.config.janela)) {
      const proxima = proximoHorarioPermitido(deps.agora, ctx.fuso, ctx.config.janela);
      if (!proxima) {
        await encerrar(END_REASON_IA_RECUSADA, { resultado: "recusada", motivo_da_recusa: "sem_horario" });
        resumo.recusadas += 1;
        continue;
      }
      await admin
        .from("voice_calls")
        .update({
          status: "starting",
          started_at: proxima.toISOString(),
          metadata: comMetadado(linha.metadata, { agendada_para: proxima.toISOString() }),
        })
        .eq("id", linha.id);
      resumo.adiadas += 1;
      continue;
    }

    const numero = ctx.fatos.contato!.phone_number!;
    try {
      await admin
        .from("voice_calls")
        .update({ started_at: deps.agora.toISOString(), peer_phone: numero })
        .eq("id", linha.id);
      await deps.originar({
        toNumber: numero,
        trunkEndpoint: ctx.troncoDiscagem!,
        channelId: linha.asterisk_channel_id,
        callerLabel: "ai",
        ligacaoId: linha.id,
        organizationId: linha.organization_id,
        leadId: linha.lead_id,
        ...(deps.fromNumber ? { fromNumber: deps.fromNumber } : {}),
      });
      resumo.discadas += 1;
    } catch (err) {
      logger.error("[ligacao-ia] originar falhou", {
        voice_call_id: linha.id,
        organization_id: linha.organization_id,
        error: err instanceof Error ? err.message : String(err),
      });
      await encerrar("failed", { resultado: "falhou" });
      resumo.falharam += 1;
    }
  }
  return resumo;
}
