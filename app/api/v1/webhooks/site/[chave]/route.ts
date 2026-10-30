/**
 * GET /api/v1/webhooks/site/[chave] — a aparência do chat do site (Nautilus).
 *
 * Pública: o widget pede ao carregar. Chave errada, canal arquivado ou empresa
 * parada respondem 404, e o widget não aparece.
 */
import { type NextRequest } from "next/server";

import { CORS, passouDoLimite, preflight, respostaJson } from "@/lib/channels/site/http";
import { sessaoPelaChave } from "@/lib/channels/site/visitante";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface Ctx {
  params: Promise<{ chave: string }>;
}

export async function OPTIONS(): Promise<Response> {
  return preflight();
}

export async function GET(req: NextRequest, ctx: Ctx): Promise<Response> {
  const { chave } = await ctx.params;
  if (await passouDoLimite(chave, req.headers, "config", 120)) {
    return respostaJson({ erro: "muitos_pedidos" }, 429, { "Retry-After": "60", ...CORS });
  }
  const sessao = await sessaoPelaChave(createAdminClient(), chave);
  if (!sessao) return respostaJson({ erro: "nao_encontrado" }, 404);
  return respostaJson({ titulo: sessao.config.titulo, boas_vindas: sessao.config.boasVindas, cor: sessao.config.cor });
}
