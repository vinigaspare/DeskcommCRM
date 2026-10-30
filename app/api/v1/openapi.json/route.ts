/**
 * GET /api/v1/openapi.json — a especificação da API pública (Nautilus).
 *
 * Pública de propósito: ela descreve as rotas, não dá acesso a nenhuma. É o que
 * o n8n e qualquer cliente de API leem para montar as chamadas.
 */
import { type NextRequest, NextResponse } from "next/server";

import { especificacaoDaApi } from "@/lib/api-publica/especificacao";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export function GET(req: NextRequest): Response {
  const base = env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  return NextResponse.json(especificacaoDaApi(base), {
    headers: { "cache-control": "public, max-age=300" },
  });
}
