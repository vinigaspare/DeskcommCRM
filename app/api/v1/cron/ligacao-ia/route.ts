/**
 * NAUTILUS (6.6, parte 1): a ligação da IA pela ElevenLabs Agents.
 *
 * A cada minuto, para as empresas com a ElevenLabs ligada: roda a fila da
 * ligação da IA (a mesma regra, horário e posse da ponte própria), discando pela
 * ElevenLabs, e depois acompanha as ligações em andamento até concluir no CRM.
 * Não precisa de Asterisk nem do agente de voz: quem conversa é a ElevenLabs,
 * e o fim é lido pela API, sem webhook.
 *
 * Rodada sem efeito não audita (CLAUDE.md §Audit log).
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { logger } from "@/lib/logger";
import { idsDeOrgsParadas } from "@/lib/organizacao/operante";
import { createAdminClient } from "@/lib/supabase/admin";
import { rodarCampanhasDeLigacao } from "@/lib/voice/campanhas/rodada";
import { acompanharLigacoesDaElevenLabs } from "@/lib/voice/elevenlabs/acompanhar";
import { CONFIGURACAO_DO_AGENTE_MUDOU_EM } from "@/lib/voice/elevenlabs/agente";
import { empresasComElevenLabsESincronia, ligarElevenLabs } from "@/lib/voice/elevenlabs/config";
import { criarDiscagemPelaElevenLabs } from "@/lib/voice/elevenlabs/discar";
import { rodarFilaDaLigacaoIa } from "@/lib/voice/ligacao-ia/discar";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }

  const admin = createAdminClient();
  const agora = new Date();
  try {
    // Empresa parada não disca. A ligação já em andamento segue sendo acompanhada
    // até o fim: concluir não gasta nada e fecha a linha.
    const paradas = new Set(await idsDeOrgsParadas(admin));
    const ligadas = (await empresasComElevenLabsESincronia(admin)).filter((e) => !paradas.has(e.organizationId));
    const empresas = ligadas.map((e) => e.organizationId);
    // Agente enviado antes da última mudança da configuração: reenvia antes de ligar.
    let reenviados = 0;
    for (const e of ligadas) {
      if (e.sincronizadoEm && e.sincronizadoEm >= CONFIGURACAO_DO_AGENTE_MUDOU_EM) continue;
      const r = await ligarElevenLabs({ admin, orgId: e.organizationId, userId: null, agora });
      if (r.ok) reenviados += 1;
      else logger.warn("[cron/ligacao-ia] não reenviou o agente", { organization_id: e.organizationId, motivo: r.motivo, requestId });
    }
    // As campanhas põem ligações na fila antes de a fila rodar (6.6, parte 2).
    const campanhas = await rodarCampanhasDeLigacao(admin, { agora, organizacoes: empresas });
    const fila = await rodarFilaDaLigacaoIa(admin, {
      originar: criarDiscagemPelaElevenLabs(admin, { agora: () => new Date() }),
      agora,
      organizacoes: { so: empresas },
    });
    const acompanhamento = await acompanharLigacoesDaElevenLabs(admin, { agora });

    const houveEfeito =
      reenviados > 0 ||
      fila.examinadas > 0 ||
      acompanhamento.atendidas > 0 ||
      acompanhamento.concluidas > 0 ||
      acompanhamento.falharam > 0 ||
      campanhas.liberadas > 0 ||
      campanhas.concluidos > 0 ||
      campanhas.devolvidos > 0 ||
      campanhas.campanhasConcluidas > 0;
    if (houveEfeito) {
      await audit({
        action: "cron.ligacao_ia_elevenlabs",
        resourceType: "voice_calls",
        requestId,
        metadata: { reenviados, campanhas, fila, acompanhamento },
      });
    }
    return ok({ empresas: empresas.length, reenviados, campanhas, fila, acompanhamento }, { requestId });
  } catch (err) {
    logger.error("[cron/ligacao-ia] rodada falhou", { error: err instanceof Error ? err.message : String(err), requestId });
    return fail("internal_error", "Falha na rodada da ligação da IA.", 500, { requestId });
  }
}

export const GET = handle;
export const POST = handle;
