/**
 * POST /api/v1/canal-instagram/desautorizar — a Meta avisa que a conta cancelou
 * a autorização do app no Instagram (Nautilus).
 *
 * Pública e sem sessão: quem chama é a Meta, com o `signed_request` assinado
 * pela chave secreta do app. A conta é desligada em todas as empresas.
 */
import { appDoInstagram, lerPedidoAssinado } from "@/lib/channels/instagram/app";
import { arquivarContaPelaMeta } from "@/lib/channels/instagram/desligar";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  const app = await appDoInstagram();
  const form = await req.formData().catch(() => null);
  const pedido = form?.get("signed_request");
  const dados = app && typeof pedido === "string" ? lerPedidoAssinado(pedido, app.appSecret) : null;
  if (!dados?.user_id) return Response.json({ error: { code: "assinatura_invalida" } }, { status: 401 });
  const desligadas = await arquivarContaPelaMeta(createAdminClient(), dados.user_id);
  logger.info("[canal-instagram/desautorizar] conta desligada pela Meta", { desligadas });
  return Response.json({ data: { desligadas } });
}
