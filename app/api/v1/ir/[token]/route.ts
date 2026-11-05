/**
 * GET /api/v1/ir/<token> — o link rastreado das automações (Nautilus, Fase 4).
 *
 * Público: quem chega é o navegador de quem tocou no botão, sem sessão. O
 * token assinado diz empresa, regra, botão, contato e destino; a rota grava o
 * clique e redireciona, levando o código do clique em `mdm`. Token inválido não redireciona para lugar nenhum. Se a
 * gravação falhar, a pessoa segue para o destino mesmo assim: o clique perdido
 * é melhor que o link quebrado.
 */
import { codigoDoClique, destinoComCodigo, lerTokenDoLink } from "@/lib/automation/link-rastreado";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const carga = lerTokenDoLink((await params).token);
  if (!carga) return new Response("link inválido", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const admin = createAdminClient();
  // O link antigo de quem foi anonimizado ainda abre, mas o clique não volta a
  // ligar a pessoa ao contato, e sem código o cadastro da página não se junta a ele.
  const { data: contato } = await admin
    .from("contacts")
    .select("is_anonymized")
    .eq("organization_id", carga.o)
    .eq("id", carga.c)
    .maybeSingle();
  if ((contato as { is_anonymized?: boolean } | null)?.is_anonymized === true) {
    return new Response(null, { status: 302, headers: { Location: carga.u, "Cache-Control": "no-store" } });
  }
  const { data, error } = await admin
    .from("cliques_em_links")
    .insert({
      organization_id: carga.o,
      rule_id: carga.r,
      botao_id: carga.b,
      contact_id: carga.c,
      url: carga.u,
    })
    .select("id")
    .single();
  if (error) logger.warn("[ir] clique não gravado", { org: carga.o, erro: error.message });
  // O código do clique segue para o destino: o cadastro feito na página volta
  // com ele e junta e-mail e WhatsApp ao contato do Instagram (webhooks/in).
  const destino = data ? destinoComCodigo(carga.u, codigoDoClique((data as { id: string }).id)) : carga.u;
  return new Response(null, { status: 302, headers: { Location: destino, "Cache-Control": "no-store" } });
}
