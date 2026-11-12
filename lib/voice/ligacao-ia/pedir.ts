/**
 * NAUTILUS (6.6): pedir uma ligação da IA para um negócio.
 *
 * Pedir não é discar. O pedido grava a ligação na fila (`voice_calls`, status
 * `starting`, com o motivo em `metadata.ligacao_ia`) e quem disca é o agente de
 * voz (`workers/voice-agent`), que é o único processo que fala com o Asterisk.
 * Assim a pessoa, a automação e a recuperação pedem pelo mesmo caminho, e o
 * horário da empresa é respeitado sem ninguém precisar lembrar dele.
 *
 * Um negócio tem no máximo uma ligação da IA na fila: pedir de novo devolve a
 * que já está lá.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { proximoHorarioPermitido } from "./horario";
import type { MetadadoDaLigacaoIa, MotivoDaLigacao } from "./missao";
import { carregarContextoParaLigar, decidirSePodeLigar, MENSAGEM_DE_NAO_LIGAR, type MotivoDeNaoLigar } from "./pode-ligar";
import { faltaProvaDePresencaDoContato } from "@/lib/voip/prova-de-presenca";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export interface PedidoDeLigacaoIa {
  organizationId: string;
  leadId: string;
  motivo: MotivoDaLigacao;
  appointmentId?: string | null;
  observacao?: string | null;
  /** Não ligar antes disto. Ausente = assim que o horário permitir. */
  naoAntesDe?: Date | null;
  pedidaPor: MetadadoDaLigacaoIa["pedida_por"];
  agora: Date;
}

export type ResultadoDoPedidoDeLigacao =
  | { ok: true; ligacaoId: string; agendadaPara: string; jaEstavaNaFila: boolean }
  | { ok: false; motivo: MotivoDeNaoLigar | "sem_horario" | "falha"; mensagem: string };

export async function pedirLigacaoDaIa(admin: Admin, p: PedidoDeLigacaoIa): Promise<ResultadoDoPedidoDeLigacao> {
  const { data: naFila } = await admin
    .from("voice_calls")
    .select("id, started_at")
    .eq("organization_id", p.organizationId)
    .eq("lead_id", p.leadId)
    .eq("provider", "sip")
    .eq("handled_by", "ai")
    .eq("status", "starting")
    .limit(1)
    .maybeSingle();
  if (naFila) {
    const f = naFila as { id: string; started_at: string };
    return { ok: true, ligacaoId: f.id, agendadaPara: f.started_at, jaEstavaNaFila: true };
  }

  const ctx = await carregarContextoParaLigar(admin, p.organizationId, p.leadId, p.agora);
  const decisao = decidirSePodeLigar(ctx.fatos);
  if (!decisao.ok) return { ok: false, motivo: decisao.motivo, mensagem: MENSAGEM_DE_NAO_LIGAR[decisao.motivo] };

  // O pedido que ninguém fez à mão (automação, recuperação) não liga para quem
  // nasceu de uma ligação recebida e ainda não provou que está no número
  // (`lib/voip/prova-de-presenca.ts`). A pessoa na ficha e a campanha que a
  // equipe montou decidem por si.
  if (
    (p.pedidaPor.tipo === "automacao" || p.pedidaPor.tipo === "recuperacao") &&
    (await faltaProvaDePresencaDoContato(admin, p.organizationId, ctx.fatos.contato!.id))
  ) {
    return { ok: false, motivo: "sem_prova_de_presenca", mensagem: MENSAGEM_DE_NAO_LIGAR.sem_prova_de_presenca };
  }

  const alvo = p.naoAntesDe && p.naoAntesDe.getTime() > p.agora.getTime() ? p.naoAntesDe : p.agora;
  const quando = proximoHorarioPermitido(alvo, ctx.fuso, ctx.config.janela);
  if (!quando) {
    return { ok: false, motivo: "sem_horario", mensagem: "O horário de ligação da empresa não tem nenhum dia marcado." };
  }

  const metadado: MetadadoDaLigacaoIa = {
    motivo: p.motivo,
    agendada_para: quando.toISOString(),
    pedida_em: p.agora.toISOString(),
    pedida_por: p.pedidaPor,
    appointment_id: p.appointmentId ?? null,
    observacao: p.observacao?.trim() || null,
    resultado: null,
    resumo: null,
    motivo_da_recusa: null,
    concluida_em: null,
    tarefa_id: null,
  };

  const { data, error } = await admin
    .from("voice_calls")
    .insert({
      organization_id: p.organizationId,
      provider: "sip",
      direction: "outbound",
      status: "starting",
      peer_phone: ctx.fatos.contato!.phone_number!,
      lead_id: p.leadId,
      contact_id: ctx.fatos.contato!.id,
      ai_agent_id: ctx.fatos.agenteDeVozId,
      handled_by: "ai",
      owner_user_id: p.pedidaPor.tipo === "usuario" ? p.pedidaPor.id : null,
      // Na fila, `started_at` é quando a ligação vai sair; o agente de voz
      // regrava com a hora real ao discar.
      started_at: quando.toISOString(),
      asterisk_channel_id: randomUUID(),
      metadata: { ligacao_ia: metadado },
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, motivo: "falha", mensagem: error?.message ?? "Não foi possível pôr a ligação na fila." };
  }
  return { ok: true, ligacaoId: (data as { id: string }).id, agendadaPara: metadado.agendada_para, jaEstavaNaFila: false };
}
