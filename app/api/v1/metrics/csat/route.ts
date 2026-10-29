/**
 * GET /api/v1/metrics/csat — a pesquisa de satisfação dos últimos 30 dias (Nautilus).
 *
 * `csat_surveys` é server-only, então a leitura é pelo cliente de serviço com o
 * `organization_id` da sessão. Atendente vê só as notas dos atendimentos dele;
 * gerente e admin veem a empresa inteira e a quebra por atendente.
 */
import { randomUUID } from "node:crypto";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { ROLE_RANK } from "@/lib/auth/types";
import { resumoDasNotas } from "@/lib/csat/config";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const JANELA_MS = 30 * 24 * 60 * 60 * 1000;

interface Linha {
  status: string;
  score: number | null;
  attendant_user_id: string | null;
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "csat_metrics" });
  if (!authz.ok) return authz.response;
  const gerente = ROLE_RANK[authz.org.role] >= ROLE_RANK.manager;

  const desde = new Date(Date.now() - JANELA_MS);
  let q = createAdminClient()
    .from("csat_surveys")
    .select("status, score, attendant_user_id")
    .eq("organization_id", authz.org.orgId)
    .gte("sent_at", desde.toISOString())
    .limit(5000);
  if (!gerente) q = q.eq("attendant_user_id", authz.user.id);
  const { data, error } = await q;
  if (error) return fail("internal_error", "Erro ao ler a pesquisa de satisfação.", 500, { requestId });

  const linhas = (data ?? []) as Linha[];
  const enviadas = linhas.filter((l) => l.status !== "failed").length;
  const notas = linhas.filter((l) => l.status === "answered" && l.score !== null).map((l) => l.score!);
  const resumo = resumoDasNotas(notas);

  const porAtendente = gerente
    ? [...new Set(linhas.map((l) => l.attendant_user_id))].map((id) => {
        const dele = linhas.filter((l) => l.attendant_user_id === id);
        const r = resumoDasNotas(
          dele.filter((l) => l.status === "answered" && l.score !== null).map((l) => l.score!),
        );
        return {
          user_id: id,
          enviadas: dele.filter((l) => l.status !== "failed").length,
          respostas: r.respostas,
          media: r.media,
          satisfeitos_pct: r.satisfeitosPct,
        };
      })
    : [];

  return ok(
    {
      window: { from: desde.toISOString(), to: new Date().toISOString() },
      enviadas,
      respostas: resumo.respostas,
      taxa_de_resposta_pct: enviadas > 0 ? Math.round((resumo.respostas / enviadas) * 100) : null,
      media: resumo.media,
      satisfeitos_pct: resumo.satisfeitosPct,
      distribuicao: resumo.distribuicao,
      por_atendente: porAtendente.sort((a, b) => b.respostas - a.respostas),
    },
    { requestId },
  );
}
