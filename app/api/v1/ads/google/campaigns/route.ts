/**
 * GET /api/v1/ads/google/campaigns — a tabela de campanhas do Google Ads no
 * período (Nautilus 6.9). Irmã de `../../meta/campaigns/route.ts`.
 *
 * Uma chamada só ao Google por leitura: o `googleAds:search` traz estado, tipo,
 * moeda da conta e métricas na mesma consulta. A conta é a da conexão do Google
 * em Configurações › Conversões, a mesma autorização que manda as conversões de
 * volta. Não há seletor de conta: a conexão guarda uma.
 *
 * Sem cache, como a da Meta: o botão da tela promete número de agora.
 * Read-only ⇒ sem audit. Piso `manager`, o mesmo da tela de Meta Ads.
 *
 * Nenhuma falha devolve 401 pelo mesmo motivo de `../../meta/_falha.ts`: o que
 * falhou é a credencial do Google, não a sessão de quem olha.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { lerCampanhas, lerConexaoGoogleParaApi } from "@/lib/plataformas-de-anuncio/google/api-google-ads";
import { montarTabelaDeCampanhasGoogle } from "@/lib/plataformas-de-anuncio/google/tabela-de-campanhas";
import { createAdminClient } from "@/lib/supabase/admin";

import { formatarCustomerId, respostaDaFalhaGoogle } from "../_falha";

export const dynamic = "force-dynamic";

const DATA = /^\d{4}-\d{2}-\d{2}$/;

const querySchema = z
  .object({
    from: z.string().regex(DATA, "data no formato AAAA-MM-DD").optional(),
    to: z.string().regex(DATA, "data no formato AAAA-MM-DD").optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: "o início do período não pode ser depois do fim",
    path: ["from"],
  });

const comoData = (d: Date) => d.toISOString().slice(0, 10);

/** Últimos 7 dias terminando ontem, pela mesma razão da rota da Meta: o dia de hoje ainda muda. */
function periodoPadrao(): { from: string; to: string } {
  const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return { from: comoData(new Date(ontem.getTime() - 6 * 24 * 60 * 60 * 1000)), to: comoData(ontem) };
}

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();

  const authz = await requireRole("manager", { requestId, resource: "ads_insights" });
  if (!authz.ok) return authz.response;
  const { org } = authz;

  const parsed = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) {
    return fail("validation_failed", "Parâmetros inválidos.", 422, {
      requestId,
      details: parsed.error.flatten(),
    });
  }
  const padrao = periodoPadrao();
  const de = parsed.data.from ?? padrao.from;
  const ate = parsed.data.to ?? padrao.to;

  const admin = createAdminClient();
  const conexao = await lerConexaoGoogleParaApi(admin, org.orgId);
  if (!conexao.ok) return respostaDaFalhaGoogle(conexao.falha, conexao.detalhe, requestId);

  const leitura = await lerCampanhas(conexao.dados, { de, ate });
  if (!leitura.ok) return respostaDaFalhaGoogle(leitura.falha, leitura.detalhe, requestId);

  const tabela = montarTabelaDeCampanhasGoogle(leitura.dados);
  return ok(
    {
      campanhas: tabela.linhas,
      totais: tabela.totais,
      moeda: tabela.moeda,
      conta: formatarCustomerId(conexao.dados.customerId),
      periodo: { from: de, to: ate },
      lido_em: new Date().toISOString(),
    },
    { requestId },
  );
}
