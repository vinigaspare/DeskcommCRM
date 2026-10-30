/**
 * POST /api/v1/webhooks/resend — os eventos dos e-mails de campanha (Nautilus).
 *
 * Assinado pelo Resend (Svix) com o segredo gravado quando o webhook foi
 * cadastrado (`RESEND_WEBHOOK_SECRET`). Sem assinatura válida: 401 e nada muda.
 * O evento vira data na linha do destinatário (`lib/email-marketing/eventos.ts`).
 * Responde 200 também para evento sem destinatário (e-mail de sistema, campanha
 * apagada): o Resend não precisa reenviar o que nunca vai casar.
 */
import { type NextRequest } from "next/server";

import { aplicarEvento, type EventoDeEmail } from "@/lib/email-marketing/eventos";
import { lerEventoAssinado } from "@/lib/email-marketing/resend";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest): Promise<Response> {
  const corpo = await req.text();
  let evento: EventoDeEmail;
  try {
    evento = (await lerEventoAssinado(corpo, req.headers)) as EventoDeEmail;
  } catch (erro) {
    logger.warn("[webhooks/resend] assinatura recusada", {
      error: (erro instanceof Error ? erro.message : String(erro)).slice(0, 160),
    });
    return Response.json({ error: { code: "assinatura_invalida", message: "assinatura inválida" } }, { status: 401 });
  }
  try {
    const desfecho = await aplicarEvento(createAdminClient(), evento);
    return Response.json({ data: { desfecho } });
  } catch (erro) {
    logger.error("[webhooks/resend] evento não aplicado", {
      tipo: evento.type,
      error: (erro instanceof Error ? erro.message : String(erro)).slice(0, 200),
    });
    // 500: o Resend tenta de novo mais tarde.
    return Response.json({ error: { code: "internal_error", message: "evento não aplicado" } }, { status: 500 });
  }
}
