/**
 * POST /api/v1/email/descadastro?t=<token> — tira o e-mail da lista da empresa (Nautilus).
 *
 * Pública: quem chama é a pessoa (pela página `/descadastro/<token>`) ou o
 * programa de e-mail (o clique único do `List-Unsubscribe-Post`, RFC 8058, que
 * manda `List-Unsubscribe=One-Click` no corpo). O token assinado diz a empresa,
 * o e-mail e a campanha (`lib/email-marketing/descadastro.ts`); token que não
 * confere recebe 400 e nada muda. Só POST: GET de robô que abre link não pode
 * descadastrar ninguém.
 */
import { type NextRequest } from "next/server";

import { lerTokenDeDescadastro } from "@/lib/email-marketing/descadastro";
import { descadastrarPeloLink } from "@/lib/email-marketing/eventos";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest): Promise<Response> {
  const token = new URL(req.url).searchParams.get("t") ?? "";
  const carga = lerTokenDeDescadastro(token, env.INTERNAL_SECRET);
  if (!carga) {
    return Response.json({ error: { code: "token_invalido", message: "Link de descadastro inválido." } }, { status: 400 });
  }
  await descadastrarPeloLink(createAdminClient(), carga);
  return Response.json({ data: { descadastrado: true } });
}
