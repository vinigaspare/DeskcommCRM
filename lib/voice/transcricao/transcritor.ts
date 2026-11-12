/**
 * Quem ouve a gravação da ligação: a MESMA escada da transcrição das mensagens
 * de áudio (`lib/messaging/media/escada-de-transcricao.ts`), com a chave da
 * empresa, a recusa do teto de gasto (`aplicarOrcamento`) e uma linha de custo
 * em `llm_calls` com o ponto `transcricao_de_audio`.
 *
 * A ligação é cortada em falas (`lib/voice/transcricao/canais.ts`) e cada fala
 * vira uma chamada ao serviço; o teto é conferido UMA vez, antes da primeira, e
 * a linha de custo é uma só, com os segundos somados. Conferir a cada fala
 * deixaria uma ligação pela metade quando o teto estoura no meio, e um texto
 * pela metade engana mais do que nenhum.
 */
import type pg from "pg";

import { createAdminClient } from "@/lib/supabase/admin";
import { resolveOrgLlmConfig, type LlmEdgeConfig, type OrgLlmConfig } from "@/lib/agent-engine/edge/llm/credentials";
import { normalizarChaveDeOrcamento } from "@/lib/agent-engine/edge/llm/orcamento";
import { aplicarOrcamento, LlmBudgetExceededError } from "@/lib/agent-engine/edge/llm/run-model-call";
import { provedorDaChamada } from "@/lib/ai/log-invocation";
import { PONTO_TRANSCRICAO_DE_AUDIO } from "@/lib/ai/pontos/registro";
import { env } from "@/lib/env";
import { chaveDeOrcamentoDaInstalacao } from "@/lib/instalacao/comportamento";
import { logger } from "@/lib/logger";
import { custoEstimadoDaTranscricaoCents } from "@/lib/messaging/media/custo-da-transcricao";
import { decidirTranscricao, type OrigemDaTranscricao } from "@/lib/messaging/media/escada-de-transcricao";
import { idiomasDaTranscricao, type TranscriptionProvider } from "@/lib/messaging/media/transcription";

export interface TranscritorDaLigacao {
  transcrever: TranscriptionProvider["transcribe"];
  provider: string;
  modelo: string;
  origem: OrigemDaTranscricao;
  /** Grava a linha de custo da ligação inteira, com os segundos ouvidos. */
  registrarCusto: (segundos: number, latenciaMs: number) => Promise<void>;
}

export type ResultadoDoTranscritor =
  | { ok: true; transcritor: TranscritorDaLigacao }
  | { ok: false; motivo: string; barradoPeloTeto: boolean };

/**
 * O idioma vai junto: sem ele o Whisper adivinha a cada fala, e numa fala curta
 * de 8 kHz adivinha errado e inventa texto em inglês (medido em 12/11/2026, na
 * caixa postal de um celular brasileiro: "Thank you. Hello?"). Vale o que a
 * instalação fixou em `TRANSCRIPTION_LANGUAGES`; sem isso, o da empresa.
 */
async function idiomasDaLigacao(orgId: string): Promise<string[]> {
  const daInstalacao = idiomasDaTranscricao(env.TRANSCRIPTION_LANGUAGES);
  if (daInstalacao.length) return daInstalacao;
  const { data } = await createAdminClient().from("organizations").select("locale").eq("id", orgId).maybeSingle();
  const locale = (data as { locale?: string | null } | null)?.locale ?? "pt-BR";
  return idiomasDaTranscricao(locale.split(/[-_]/)[0] ?? "pt");
}

export async function montarTranscritorDaLigacao(pool: pg.Pool, orgId: string): Promise<ResultadoDoTranscritor> {
  const llmCfg: LlmEdgeConfig = {
    anthropicApiKey: process.env.ANTHROPIC_API_KEY,
    openaiApiKey: process.env.OPENAI_API_KEY,
    openrouterApiKey: process.env.OPENROUTER_API_KEY,
    cacheTtl: "1h",
  };
  let llm: OrgLlmConfig | null = null;
  try {
    llm = await resolveOrgLlmConfig(pool, llmCfg, orgId);
  } catch {
    // Sem credencial padrão a escada ainda pode achar a chave OpenAI ou o serviço da instalação.
  }
  const chaveOpenai = async (): Promise<string | null> => {
    if (llm?.provider === "openai") return llm.apiKey;
    try {
      return (await resolveOrgLlmConfig(pool, llmCfg, orgId, { provider: "openai" })).apiKey;
    } catch {
      return null;
    }
  };
  const decisao = await decidirTranscricao({
    conversa: llm ? { provider: llm.provider, apiKey: llm.apiKey, modelId: llm.defaultModel } : null,
    chaveOpenai,
    idiomas: await idiomasDaLigacao(orgId),
  });
  if (!decisao.transcriber) return { ok: false, motivo: decisao.motivo, barradoPeloTeto: false };

  const provider = decisao.anuncio.provider;
  const modelo = decisao.anuncio.modelId ?? "";
  if (llm) {
    try {
      await aplicarOrcamento({
        db: pool,
        organizationId: orgId,
        orcamentoDaConfig: llm.orcamento,
        orcamentoIndisponivelPorque: llm.orcamentoIndisponivelPorque,
        chave: chaveDeOrcamentoDaInstalacao(normalizarChaveDeOrcamento(env.AI_BUDGET_ENFORCEMENT)),
        origemDaChave: llm.origemDaChave,
        purpose: PONTO_TRANSCRICAO_DE_AUDIO,
        provider,
        model: modelo,
        origem: decisao.origem,
        input: { tenantId: orgId },
        log: logger,
      });
    } catch (err) {
      if (!(err instanceof LlmBudgetExceededError)) throw err;
      return { ok: false, motivo: "o limite de gasto com IA deste mês foi atingido", barradoPeloTeto: true };
    }
  }

  const transcriber = decisao.transcriber;
  return {
    ok: true,
    transcritor: {
      transcrever: (audio, mime) => transcriber.transcribe(audio, mime),
      provider,
      modelo,
      origem: decisao.origem,
      registrarCusto: async (segundos, latenciaMs) => {
        const { error } = await createAdminClient()
          .from("llm_calls")
          .insert({
            organization_id: orgId,
            status: "ok",
            purpose: PONTO_TRANSCRICAO_DE_AUDIO,
            provider: provedorDaChamada(provider, modelo),
            model: modelo,
            input_tokens: 0,
            output_tokens: 0,
            cache_read_tokens: 0,
            cache_write_tokens: 0,
            cost_cents: custoEstimadoDaTranscricaoCents(modelo, segundos),
            latency_ms: latenciaMs,
            origem_da_escolha: decisao.origem,
          });
        if (error) logger.warn("[ligacao/transcricao] linha de custo recusada", { organization_id: orgId, error: error.message });
      },
    },
  };
}
