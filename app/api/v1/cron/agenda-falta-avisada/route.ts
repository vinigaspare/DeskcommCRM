/**
 * NAUTILUS (6.4 do pós-virada): a falta de quem AVISOU que não vem.
 *
 * Quando o cliente diz na conversa que não vem e não remarca, o agente registra
 * o aviso no compromisso (`fn_appointment_absence_notice`, pela ferramenta de
 * desfecho). Esta rota passa a cada 15 minutos e, depois do horário com
 * tolerância, marca a falta sozinha (`fn_appointment_absence_to_no_show`): só
 * se ninguém remarcou depois do aviso, e só em organização operante. A falta
 * marcada liga a recuperação de no-show que já existe e leva o negócio para a
 * etapa "Não compareceu" quando o funil tem uma.
 *
 * Decisão do Vinicius em 02/11/2026: fora deste caso, falta continua sendo
 * marcada só pela equipe (a pessoa pode ter vindo sem ninguém registrar). Aqui
 * quem avisou foi o próprio cliente.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { fecharOLacoDaFaltaAvisada } from "@/app/api/v1/agenda/agendamentos/_handler";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import type { SituacaoAnterior } from "@/lib/agenda/laco";
import { logger } from "@/lib/logger";
import { idsDeOrgsParadas } from "@/lib/organizacao/operante";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Tolerância depois do início: atraso não é falta. */
const TOLERANCIA_EM_MINUTOS = 30;
const LIMITE_DA_VARREDURA = 100;

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }

  const admin = createAdminClient();
  const corte = new Date(Date.now() - TOLERANCIA_EM_MINUTOS * 60_000).toISOString();
  const { data, error } = await admin
    .from("calendar_appointments")
    .select("id, organization_id")
    .not("absence_notice_at", "is", null)
    .in("status", ["pending", "confirmed"])
    .lt("starts_at", corte)
    .order("starts_at", { ascending: true })
    .limit(LIMITE_DA_VARREDURA);
  if (error) {
    logger.error("[agenda-falta-avisada] consulta falhou", { error: error.message, requestId });
    return fail("internal_error", "Falha ao buscar avisos de falta.", 500, { requestId });
  }

  const paradas = new Set(await idsDeOrgsParadas(admin));
  const candidatos = (data ?? []).filter((linha) => !paradas.has(linha.organization_id));
  const marcados: { id: string; organization_id: string }[] = [];

  for (const linha of candidatos) {
    const { data: r, error: erro } = await admin.rpc("fn_appointment_absence_to_no_show", {
      p_org: linha.organization_id,
      p_id: linha.id,
      p_grace_minutes: TOLERANCIA_EM_MINUTOS,
    });
    if (erro) {
      logger.error("[agenda-falta-avisada] marcação falhou", {
        appointment_id: linha.id,
        organization_id: linha.organization_id,
        error: erro.message,
        requestId,
      });
      continue;
    }
    const resultado = (r ?? {}) as {
      marcado?: boolean;
      anterior?: string;
      contact_id?: string | null;
      time_zone?: string;
      event_type_id?: string | null;
    };
    if (!resultado.marcado) continue;
    marcados.push(linha);
    await fecharOLacoDaFaltaAvisada(admin, {
      organizationId: linha.organization_id,
      appointmentId: linha.id,
      contactId: resultado.contact_id ?? null,
      anterior: (resultado.anterior ?? "confirmed") as SituacaoAnterior,
      fuso: resultado.time_zone ?? "America/Sao_Paulo",
      eventTypeId: resultado.event_type_id ?? null,
      requestId,
    }).catch((err) =>
      logger.error("[agenda-falta-avisada] laço da falta falhou", {
        appointment_id: linha.id,
        organization_id: linha.organization_id,
        error: err instanceof Error ? err.message : String(err),
        requestId,
      }),
    );
  }

  // Rodada sem efeito não audita (CLAUDE.md §Audit log).
  if (marcados.length > 0) {
    for (const m of marcados) {
      await audit({
        action: "agenda.falta_avisada_marcada",
        organizationId: m.organization_id,
        resourceType: "calendar_appointment",
        resourceId: m.id,
        requestId,
        metadata: { origem: "contact_notice", tolerancia_minutos: TOLERANCIA_EM_MINUTOS },
      });
    }
  }

  return ok({ examinados: candidatos.length, marcados: marcados.length }, { requestId });
}

export const GET = handle;
export const POST = handle;
