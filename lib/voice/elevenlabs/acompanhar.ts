/**
 * NAUTILUS (6.6, parte 1): acompanha as ligações da IA que estão na
 * ElevenLabs até o fim e as conclui no CRM.
 *
 * Lê a conversa pelo id (`GET /v1/convai/conversations/{id}`), sem webhook:
 * funciona com a instalação atrás de NAT e sem URL pública. Enquanto a conversa
 * corre, a linha passa a `connected`. Quando ela termina (`done` ou `failed`):
 *
 * - a posse da conclusão é tomada trocando o status para `ended` só se ele
 *   ainda não for `ended`: duas rodadas juntas não concluem duas vezes;
 * - transcrição, duração e créditos vão para `voice_calls`;
 * - o resultado coletado pela ElevenLabs entra como o "registro da IA", e o
 *   resumo dela como o resumo, na mesma `concluirLigacaoDaIa` da ponte própria
 *   (agenda, tarefa de retorno, recusa de ligação, linha do tempo);
 * - o uso vai para `llm_calls` sem preço em centavos: a ElevenLabs cobra em
 *   créditos do plano, e o número de créditos fica em `metadata.elevenlabs`.
 *
 * Conversa que não termina em 30 minutos é encerrada como falha.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { registrarChamadaDeIa } from "@/lib/ai/usage/registrar-chamada";
import { concluirLigacaoDaIa } from "@/lib/voice/ligacao-ia/concluir";
import type { TurnoDaLigacao } from "@/lib/voice/ligacao-ia/resumo";

import { quemAtendeu } from "@/lib/voice/ligacao-ia/abertura";

import { resultadoColetado } from "./agente";
import { lerConversa, type ConversaDaElevenLabs } from "./cliente";
import { lerConfigDaElevenLabs } from "./config";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export const PURPOSE_DA_LIGACAO_ELEVENLABS = "voz_ao_vivo";
const PRAZO_MAXIMO_MS = 30 * 60_000;

interface LinhaEmAndamento {
  id: string;
  organization_id: string;
  lead_id: string | null;
  contact_id: string | null;
  ai_agent_id: string | null;
  status: string;
  answered_at: string | null;
  metadata: Record<string, unknown> | null;
}

export interface ResumoDoAcompanhamento {
  lidas: number;
  atendidas: number;
  concluidas: number;
  falharam: number;
}

function elevenlabsDoMetadado(metadata: Record<string, unknown> | null) {
  const e = metadata?.elevenlabs as { conversa_id?: string; pedida_em?: string } | undefined;
  return e?.conversa_id ? { conversaId: e.conversa_id, pedidaEm: e.pedida_em ?? null } : null;
}

/** Transcrição da ElevenLabs no formato de `voice_calls.transcript`. */
/**
 * Caiu na caixa postal ou numa gravação? A ferramenta de caixa postal da
 * ElevenLabs encerra a ligação; e, sem ela, a fala da gravação ("deixe sua
 * mensagem após o sinal") entra na transcrição como se fosse a pessoa. Nos dois
 * casos a ligação conta como não atendida: na campanha, tenta de novo.
 */
export function caiuNaCaixaPostal(conversa: ConversaDaElevenLabs): boolean {
  if ((conversa.ferramentas ?? []).includes("voicemail_detection")) return true;
  if (/voicemail|answering machine|caixa postal/i.test(conversa.motivoDoFim ?? "")) return true;
  return conversa.transcript.some((t) => t.role === "user" && quemAtendeu(t.message ?? "") === "caixa_postal");
}

export function turnosDaConversa(conversa: ConversaDaElevenLabs, inicio: Date): Array<TurnoDaLigacao & { ts: string }> {
  return conversa.transcript
    .filter((t) => (t.message ?? "").trim().length > 0)
    .map((t) => ({
      speaker: t.role === "user" ? "customer" : "agent",
      text: (t.message ?? "").trim(),
      ts: new Date(inicio.getTime() + (t.time_in_call_secs ?? 0) * 1000).toISOString(),
    }));
}

/**
 * A nota da conversa (como o AuditorIA da 3C): a ElevenLabs dá de 0 a 10, com
 * um ponto forte e um a melhorar, a partir da transcrição. Nota fora da régua
 * fica de fora.
 */
export function avaliacaoDaConversa(dados: Record<string, string | null>) {
  const n = Number(dados.nota);
  return {
    nota: Number.isInteger(n) && n >= 0 && n <= 10 && dados.nota !== null && dados.nota !== "" ? n : null,
    ponto_forte: (dados.ponto_forte ?? "").trim().slice(0, 300) || null,
    ponto_fraco: (dados.ponto_fraco ?? "").trim().slice(0, 300) || null,
  };
}

export async function acompanharLigacoesDaElevenLabs(
  admin: Admin,
  deps: { agora: Date; fetch?: typeof fetch; limite?: number },
): Promise<ResumoDoAcompanhamento> {
  const r: ResumoDoAcompanhamento = { lidas: 0, atendidas: 0, concluidas: 0, falharam: 0 };
  const { data, error } = await admin
    .from("voice_calls")
    .select("id, organization_id, lead_id, contact_id, ai_agent_id, status, answered_at, metadata")
    .eq("provider", "sip")
    .eq("handled_by", "ai")
    .in("status", ["ringing", "connected"])
    .not("metadata->elevenlabs->>conversa_id", "is", null)
    .order("started_at", { ascending: true })
    .limit(deps.limite ?? 20);
  if (error) throw new Error(`acompanhamento da ElevenLabs: ${error.message}`);

  const chaves = new Map<string, string | null>();
  for (const linha of (data ?? []) as LinhaEmAndamento[]) {
    const e = elevenlabsDoMetadado(linha.metadata);
    if (!e) continue;
    if (!chaves.has(linha.organization_id)) {
      chaves.set(linha.organization_id, (await lerConfigDaElevenLabs(admin, linha.organization_id))?.chave ?? null);
    }
    const chave = chaves.get(linha.organization_id);
    if (!chave) continue;

    let conversa: ConversaDaElevenLabs;
    try {
      conversa = await lerConversa(chave, e.conversaId, deps.fetch);
    } catch (err) {
      logger.warn("[ligacao-ia/elevenlabs] não leu a conversa", {
        voice_call_id: linha.id,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    r.lidas += 1;

    const pedidaEm = e.pedidaEm ? new Date(e.pedidaEm) : deps.agora;
    const terminou = conversa.status === "done" || conversa.status === "failed";
    const venceu = deps.agora.getTime() - pedidaEm.getTime() > PRAZO_MAXIMO_MS;

    if (!terminou && !venceu) {
      if (conversa.status === "in-progress" && linha.status === "ringing") {
        await admin
          .from("voice_calls")
          .update({ status: "connected", answered_at: deps.agora.toISOString() })
          .eq("id", linha.id)
          .eq("status", "ringing");
        r.atendidas += 1;
      }
      continue;
    }

    const turnos = turnosDaConversa(conversa, pedidaEm);
    const caixaPostal = caiuNaCaixaPostal(conversa);
    const atendeu = !caixaPostal && turnos.some((t) => t.speaker === "customer");
    const duracaoMs = conversa.duracaoS !== null ? Math.round(conversa.duracaoS * 1000) : null;
    const endReason = !terminou
      ? "timeout"
      : conversa.status === "failed"
        ? "failed"
        : caixaPostal
          ? "voicemail"
          : atendeu
            ? "user_ended"
            : "no_answer";
    const metadata = {
      ...(linha.metadata ?? {}),
      elevenlabs: {
        ...((linha.metadata?.elevenlabs as Record<string, unknown> | undefined) ?? {}),
        status: conversa.status,
        creditos: conversa.custo,
        motivo_do_fim: conversa.motivoDoFim,
        ...(caixaPostal ? { caixa_postal: true } : {}),
        ...(atendeu ? { avaliacao: avaliacaoDaConversa(conversa.dados) } : {}),
      },
    };

    // Posse da conclusão: só quem trocar para `ended` conclui.
    const { data: tomada } = await admin
      .from("voice_calls")
      .update({
        status: "ended",
        end_reason: endReason,
        ended_at: deps.agora.toISOString(),
        answered_at: linha.answered_at ?? (atendeu ? pedidaEm.toISOString() : null),
        duration_ms: duracaoMs,
        transcript: turnos,
        metadata,
      })
      .eq("id", linha.id)
      .neq("status", "ended")
      .select("id")
      .maybeSingle();
    if (!tomada) continue;

    if (endReason === "failed" || endReason === "timeout") r.falharam += 1;
    else r.concluidas += 1;

    await registrarChamadaDeIa(admin as never, {
      organization_id: linha.organization_id,
      agent_id: linha.ai_agent_id,
      contact_id: linha.contact_id,
      purpose: PURPOSE_DA_LIGACAO_ELEVENLABS,
      provider: "elevenlabs",
      model: "elevenlabs-agents",
      input_tokens: 0,
      output_tokens: 0,
      cost_cents: null,
      latency_ms: duracaoMs ?? 0,
    });

    const registro = resultadoColetado(conversa.dados);
    await concluirLigacaoDaIa(
      admin,
      {
        ligacao: {
          id: linha.id,
          organization_id: linha.organization_id,
          lead_id: linha.lead_id,
          contact_id: linha.contact_id,
          ai_agent_id: linha.ai_agent_id,
          metadata,
        },
        atendeu,
        turnos,
        registroDaIa: registro,
        duracaoMs,
        agora: deps.agora,
        extras: { notaNps: Number.isInteger(Number(conversa.dados.nota_nps)) && conversa.dados.nota_nps ? Number(conversa.dados.nota_nps) : null },
      },
      {
        // O resumo coletado em português vence o da ElevenLabs, que às vezes vem em inglês.
        resumir: async () => {
          const resumo = (conversa.dados.resumo ?? "").trim() || conversa.resumo;
          return resumo ? { resumo, resultado: registro?.resultado ?? "outro" } : null;
        },
      },
    );
  }
  return r;
}
