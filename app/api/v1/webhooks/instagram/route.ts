/**
 * GET  /api/v1/webhooks/instagram — o aperto de mão da Meta ao cadastrar o webhook.
 * POST /api/v1/webhooks/instagram — os eventos das contas conectadas (Nautilus).
 *
 * O GET devolve o `hub.challenge` quando o `hub.verify_token` é o da instalação
 * (`tokenDeVerificacao`). O POST confere o `X-Hub-Signature-256` com a chave
 * secreta do app, sobre o corpo CRU, antes de ler qualquer coisa; sem app
 * configurado ou com assinatura errada, 401. A entrada é síncrona e curta: a
 * Meta espera 200 em até 20 s e reenvia o que não recebeu.
 */
import { type NextRequest } from "next/server";

import { appDoInstagram, assinaturaDoWebhookConfere, tokenDeVerificacao } from "@/lib/channels/instagram/app";
import { receberEventoDoInstagram, type CorpoDoWebhook } from "@/lib/channels/instagram/entrada";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest): Promise<Response> {
  const p = req.nextUrl.searchParams;
  if (p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === tokenDeVerificacao()) {
    return new Response(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("forbidden", { status: 403 });
}

export async function POST(req: NextRequest): Promise<Response> {
  const corpo = await req.text();
  const app = await appDoInstagram();
  if (!app || !assinaturaDoWebhookConfere(corpo, req.headers.get("x-hub-signature-256"), app.appSecret)) {
    logger.warn("[webhooks/instagram] assinatura recusada", { app_configurado: Boolean(app) });
    return Response.json({ error: { code: "assinatura_invalida", message: "assinatura inválida" } }, { status: 401 });
  }
  let evento: CorpoDoWebhook;
  try {
    evento = JSON.parse(corpo) as CorpoDoWebhook;
  } catch {
    return Response.json({ error: { code: "corpo_invalido", message: "corpo inválido" } }, { status: 400 });
  }
  try {
    const r = await receberEventoDoInstagram(createAdminClient(), evento);
    return Response.json({ data: r });
  } catch (erro) {
    logger.error("[webhooks/instagram] evento não entrou", {
      error: (erro instanceof Error ? erro.message : String(erro)).slice(0, 200),
    });
    // 500: a Meta tenta de novo mais tarde.
    return Response.json({ error: { code: "internal_error", message: "evento não entrou" } }, { status: 500 });
  }
}
