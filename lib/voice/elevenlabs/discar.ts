/**
 * NAUTILUS (6.6, parte 1): o `originar` da fila da ligação da IA pela
 * ElevenLabs Agents.
 *
 * A fila (`lib/voice/ligacao-ia/discar.ts`) já tomou posse da linha, conferiu a
 * regra e o horário. Aqui: monta a missão da ligação (lida agora, porque o
 * horário pode ter mudado enquanto a ligação esperava), pede a ligação e grava o
 * id da conversa em `metadata.elevenlabs`, que é por onde `acompanhar.ts` a
 * segue até o fim. Falha lança: a fila marca a linha como `failed`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { contextoDaMissao } from "@/lib/voice/ligacao-ia/contexto";
import type { PedidoDeOriginar } from "@/lib/voice/ligacao-ia/discar";
import { lerMetadadoDaLigacaoIa } from "@/lib/voice/ligacao-ia/missao";

import { promptDaLigacao } from "./agente";
import { pedirLigacao } from "./cliente";
import { lerConfigDaElevenLabs } from "./config";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export class ElevenLabsNaoConfigurada extends Error {
  constructor(readonly motivo: "sem_config" | "sem_ids" | "sem_metadado" | "sem_agente_de_voz") {
    super(`ligação pela ElevenLabs sem ${motivo}`);
    this.name = "ElevenLabsNaoConfigurada";
  }
}

export function criarDiscagemPelaElevenLabs(admin: Admin, deps: { agora: () => Date; fetch?: typeof fetch }) {
  return async function originarPelaElevenLabs(p: PedidoDeOriginar): Promise<void> {
    const cfg = await lerConfigDaElevenLabs(admin, p.organizationId);
    if (!cfg) throw new ElevenLabsNaoConfigurada("sem_config");
    if (!cfg.agenteId || !cfg.numeroId) throw new ElevenLabsNaoConfigurada("sem_ids");

    const [{ data: linha }, { data: agente }] = await Promise.all([
      admin.from("voice_calls").select("metadata").eq("id", p.ligacaoId).eq("organization_id", p.organizationId).maybeSingle(),
      admin
        .from("ai_agents")
        .select("id, system_prompt")
        .eq("organization_id", p.organizationId)
        .eq("channel", "voice")
        .eq("is_active", true)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle(),
    ]);
    const metadata = ((linha as { metadata?: Record<string, unknown> } | null)?.metadata ?? {}) as Record<string, unknown>;
    const meta = lerMetadadoDaLigacaoIa(metadata);
    if (!meta) throw new ElevenLabsNaoConfigurada("sem_metadado");
    const a = agente as { id: string; system_prompt: string | null } | null;
    if (!a) throw new ElevenLabsNaoConfigurada("sem_agente_de_voz");

    const agora = deps.agora();
    const ctx = await contextoDaMissao(admin, { organization_id: p.organizationId, lead_id: p.leadId }, meta, agora);
    const { conversaId } = await pedirLigacao(
      cfg.chave,
      {
        agenteId: cfg.agenteId,
        numeroId: cfg.numeroId,
        destino: p.toNumber,
        prompt: promptDaLigacao(a.system_prompt ?? "", ctx),
        // Só ids e o primeiro nome: as variáveis aparecem no painel da ElevenLabs.
        variaveis: {
          ligacao_id: p.ligacaoId,
          empresa_id: p.organizationId,
          primeiro_nome: ctx.primeiroNome ?? "",
          motivo: ctx.motivo,
        },
        palavrasChave: [ctx.primeiroNome, ctx.empresa].filter((p): p is string => Boolean(p && p.trim())),
      },
      deps.fetch,
    );

    await admin
      .from("voice_calls")
      .update({
        ai_agent_id: a.id,
        metadata: { ...metadata, elevenlabs: { conversa_id: conversaId, agente_id: cfg.agenteId, pedida_em: agora.toISOString() } },
      })
      .eq("id", p.ligacaoId)
      .eq("organization_id", p.organizationId);
  };
}
