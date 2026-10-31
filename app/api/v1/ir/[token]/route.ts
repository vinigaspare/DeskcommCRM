/**
 * GET /api/v1/ir/<token> — o link rastreado das automações (Nautilus, Fase 4).
 *
 * Público: quem chega é o navegador de quem tocou no botão, sem sessão. O
 * token assinado diz empresa, regra, botão, contato e destino; a rota grava o
 * clique e redireciona. Token inválido não redireciona para lugar nenhum. Se a
 * gravação falhar, a pessoa segue para o destino mesmo assim: o clique perdido
 * é melhor que o link quebrado.
 */
import { lerTokenDoLink } from "@/lib/automation/link-rastreado";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const carga = lerTokenDoLink((await params).token);
  if (!carga) return new Response("link inválido", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const { error } = await createAdminClient().from("cliques_em_links").insert({
    organization_id: carga.o,
    rule_id: carga.r,
    botao_id: carga.b,
    contact_id: carga.c,
    url: carga.u,
  });
  if (error) logger.warn("[ir] clique não gravado", { org: carga.o, erro: error.message });
  return new Response(null, { status: 302, headers: { Location: carga.u, "Cache-Control": "no-store" } });
}
