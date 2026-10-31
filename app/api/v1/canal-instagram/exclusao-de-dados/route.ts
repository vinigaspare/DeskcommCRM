/**
 * POST /api/v1/canal-instagram/exclusao-de-dados — a Meta repassa o pedido de
 * exclusão de dados de quem usou o login do Instagram (Nautilus).
 *
 * Pública e sem sessão: quem chama é a Meta, com o `signed_request`. A conta é
 * desligada e o token apagado; a resposta segue o formato que a Meta exige
 * (`url` para acompanhar e `confirmation_code`).
 */
import { randomUUID } from "node:crypto";

import { appDoInstagram, lerPedidoAssinado } from "@/lib/channels/instagram/app";
import { arquivarContaPelaMeta } from "@/lib/channels/instagram/desligar";
import { env } from "@/lib/env";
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
  const codigo = randomUUID();
  logger.info("[canal-instagram/exclusao-de-dados] pedido da Meta atendido", { desligadas, codigo });
  return Response.json({
    url: `${env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/legal/privacy`,
    confirmation_code: codigo,
  });
}
