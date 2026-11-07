/**
 * As portas dos consumidores de mensagem do atendimento humano. Injetadas para o
 * invariante trocar só o que sai para fora (o envio e o ritmo do canal) e deixar
 * banco, regras e funções de verdade.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { DecisaoDeEspacamento } from "@/lib/agent-engine/pacing/ledger-supabase";

import type { EnvioDaResposta, RespostaEnviada } from "./fatos";

export interface DepsDaResposta {
  admin: SupabaseClient;
  agora(): Date;
  origemDoDreno(): "worker" | "request";
  haAgenteNoNumero(organizationId: string, channelSessionId: string): Promise<boolean>;
  pacing: {
    decide(
      organizationId: string,
      channelSessionId: string,
      agora: Date,
    ): Promise<DecisaoDeEspacamento>;
    registraEnvio(organizationId: string, channelSessionId: string, quando: Date): Promise<void>;
  };
  envia(admin: SupabaseClient, entrada: EnvioDaResposta): Promise<RespostaEnviada>;
}

/** Imports tardios: o topo é carregado por `register-handlers` em todo processo. */
export async function depsDeProducao(): Promise<DepsDaResposta> {
  const [
    { createAdminClient },
    { origemDoDreno },
    { criarPacingDoCanal },
    { haQuemAtendaASessao },
    { getRequestPool },
    { enviarRespostaAutomatica },
  ] = await Promise.all([
    import("@/lib/supabase/admin"),
    import("@/lib/event-log/origem-do-dreno"),
    import("@/lib/agent-engine/pacing/ledger-supabase"),
    import("@/lib/ai/agents/quem-atende-a-sessao"),
    import("@/lib/agent-engine/db/request-pool"),
    import("./fatos"),
  ]);
  const admin = createAdminClient();
  return {
    admin,
    agora: () => new Date(),
    origemDoDreno,
    // Sem os pausados: pausar pela tela mantém a versão publicada, o portão do
    // dreno abre e o turno sai na pausa sem dizer nada ao contato. Para quem
    // pergunta "a IA vai falar com ele?", agente pausado não vai. `null` (o banco
    // não devolveu linha) conta como "há": na dúvida, não se fala por cima.
    haAgenteNoNumero: async (org, canal) =>
      (await haQuemAtendaASessao(getRequestPool(), org, canal, { ignorarPausados: true })) !== false,
    pacing: await criarPacingDoCanal(admin),
    envia: enviarRespostaAutomatica,
  };
}
