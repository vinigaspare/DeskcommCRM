/**
 * NAUTILUS (6.6, Fase A): discar a ligação da IA pela API4COM.
 *
 * Substitui o `originateCall` do ARI na fila (`lib/voice/ligacao-ia/discar.ts`)
 * quando `LIGACAO_IA_DISCAGEM=api4com`. O caminho é o da documentação:
 *
 *  1. grava `metadata.api4com.pedida_em` ANTES do pedido, para o webhook achar
 *     a linha mesmo que o aviso chegue antes da resposta;
 *  2. avisa o agente de voz de qual ligação é a próxima perna do ramal
 *     (`aoPedir`): a API4COM toca primeiro o ramal, e a perna que chega ao
 *     Asterisk não traz os nossos ids;
 *  3. `POST /calls`. O 200 volta quando o Asterisk atende o ramal.
 *
 * Sem resposta em 90 s, não repete nem falha a linha: a ligação pode ter
 * saído, e quem fecha a linha é o agente de voz (a perna atendida ou não).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import type { PedidoDeOriginar } from "../ligacao-ia/discar";
import { ErroDaApi4com, pedirLigacao } from "./cliente";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export interface ConfigDaDiscagemApi4com {
  token: string;
  ramal: string;
  gateway: string;
  /** Chamado antes do `POST /calls`, com o uuid do AudioSocket da linha. */
  aoPedir: (pendente: { ligacaoId: string; organizationId: string; audioSocketUuid: string }) => void;
  /** Chamado quando o pedido falhou de vez: a perna não vem mais. */
  aoDesistir: (ligacaoId: string) => void;
  agora?: () => Date;
  fetch?: typeof fetch;
}

async function juntarNoMetadado(admin: Admin, ligacaoId: string, organizationId: string, parcial: Record<string, unknown>) {
  const { data } = await admin.from("voice_calls").select("metadata").eq("id", ligacaoId).eq("organization_id", organizationId).maybeSingle();
  const metadata = ((data as { metadata?: Record<string, unknown> } | null)?.metadata ?? {}) as Record<string, unknown>;
  const atual = (metadata.api4com as Record<string, unknown> | undefined) ?? {};
  await admin
    .from("voice_calls")
    .update({ metadata: { ...metadata, api4com: { ...atual, ...parcial } } })
    .eq("id", ligacaoId)
    .eq("organization_id", organizationId);
}

export function criarDiscagemPelaApi4com(admin: Admin, cfg: ConfigDaDiscagemApi4com) {
  const agora = cfg.agora ?? (() => new Date());
  return async function originarPelaApi4com(p: PedidoDeOriginar): Promise<void> {
    await juntarNoMetadado(admin, p.ligacaoId, p.organizationId, { pedida_em: agora().toISOString(), ramal: cfg.ramal });
    cfg.aoPedir({ ligacaoId: p.ligacaoId, organizationId: p.organizationId, audioSocketUuid: p.channelId });
    try {
      const { id } = await pedirLigacao(
        {
          token: cfg.token,
          ramal: cfg.ramal,
          destino: p.toNumber,
          // Só ids, em texto: a documentação pede que nada pessoal vá aqui.
          metadata: { gateway: cfg.gateway, empresa: p.organizationId, negocio: p.leadId, ligacao: p.ligacaoId },
        },
        cfg.fetch,
      );
      await juntarNoMetadado(admin, p.ligacaoId, p.organizationId, { id });
    } catch (err) {
      if (err instanceof ErroDaApi4com && err.semResposta) {
        logger.warn("[ligacao-ia/api4com] POST /calls sem resposta; não repete", { voice_call_id: p.ligacaoId });
        await juntarNoMetadado(admin, p.ligacaoId, p.organizationId, { sem_resposta_em: agora().toISOString() });
        return;
      }
      cfg.aoDesistir(p.ligacaoId);
      if (err instanceof ErroDaApi4com) {
        await juntarNoMetadado(admin, p.ligacaoId, p.organizationId, { erro: { status: err.status, codigo: err.codigo } });
      }
      throw err;
    }
  };
}
