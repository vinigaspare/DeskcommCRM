import { NextResponse, type NextRequest } from "next/server";
import { googlePushCandidates } from "@/lib/agenda/google/candidates";
import { apenasDeMembrosAtivos } from "@/lib/agenda/google/membros";
import {
  retirarEventosDoGoogle,
  soltarTokensSemRetiradaPendente,
} from "@/lib/agenda/google/retiradas";
import { reconcileAppointment } from "@/lib/agenda/google/sync-executor";
import { audit } from "@/lib/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { autorizaCron } from "@/lib/auth/cron-auth";
export const dynamic = "force-dynamic";
async function executar(req: NextRequest) {
  if (!autorizaCron(req))
    return NextResponse.json(
      { error: { code: "unauthenticated", message: "cron secret inválido" } },
      { status: 401 },
    );
  const db = createAdminClient();
  // Primeiro o que tem de SAIR do Google: eventos de contato anonimizado e de
  // agenda desconectada (migration 9972). Independe da pendência de publicação.
  await retirarDoGoogle(db);
  const { data, error } = await googlePushCandidates(db);
  if (error)
    return NextResponse.json(
      { error: { code: "internal_error", message: "Não foi possível ler a pendência Google." } },
      { status: 500 },
    );
  const effects = new Map<string, { processados: number; falhas: number }>();
  const active = await apenasDeMembrosAtivos(db, data ?? []);
  for (const item of active) {
    let result: string;
    try {
      result = await reconcileAppointment(db, item.organization_id, item.id);
    } catch {
      result = "failed";
    }
    if (result === "busy" || result === "unchanged" || result === "terminal") continue;
    const summary = effects.get(item.organization_id) ?? { processados: 0, falhas: 0 };
    if (result === "processed") summary.processados++;
    else summary.falhas++;
    effects.set(item.organization_id, summary);
  }
  for (const [organizationId, summary] of effects) {
    if (summary.processados > 0 || summary.falhas > 0)
      await audit({
        action: "agenda.google.sync_executado",
        organizationId,
        metadata: { direcao: "ida", ...summary },
      });
  }
  return NextResponse.json({ data: { candidatos: data?.length ?? 0, organizacoes: effects.size } });
}
/**
 * A rodada das retiradas. Audita por organização só quando fez algo: rodada
 * vazia não é mutação. A conexão desconectada que guardava o token só para
 * terminar as retiradas o perde aqui, quando não falta nenhuma.
 */
async function retirarDoGoogle(db: ReturnType<typeof createAdminClient>) {
  let resumo: Awaited<ReturnType<typeof retirarEventosDoGoogle>>;
  try {
    resumo = await retirarEventosDoGoogle(db);
  } catch {
    return;
  }
  for (const [organizationId, r] of resumo.porOrganizacao) {
    if (r.retirados + r.ja_nao_existiam + r.sem_acesso + r.desistiu + r.adiados > 0)
      await audit({
        action: "agenda.google.retirada_executada",
        organizationId,
        metadata: { ...r },
      });
  }
  const soltas = await soltarTokensSemRetiradaPendente(db).catch(() => []);
  if (soltas.length > 0) {
    for (const conexao of soltas)
      await audit({
        action: "agenda.google.token_apagado",
        organizationId: conexao.organization_id,
        resourceType: "calendar_connections",
        resourceId: conexao.id,
        metadata: { motivo: "retiradas_concluidas" },
      });
  }
}
export const GET = executar;
export const POST = executar;
