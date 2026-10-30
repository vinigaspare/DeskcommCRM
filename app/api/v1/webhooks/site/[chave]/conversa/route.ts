/**
 * POST /api/v1/webhooks/site/[chave]/conversa — o formulário do chat do site (Nautilus).
 *
 * Recebe nome, WhatsApp e e-mail, abre a conversa e devolve o segredo que o
 * navegador guarda para ler e escrever nela (`lib/channels/site/visitante.ts`).
 */
import { type NextRequest } from "next/server";

import { passouDoLimite, preflight, respostaJson } from "@/lib/channels/site/http";
import { abrirConversaDoVisitante, formularioSchema, sessaoPelaChave } from "@/lib/channels/site/visitante";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface Ctx {
  params: Promise<{ chave: string }>;
}

export async function OPTIONS(): Promise<Response> {
  return preflight();
}

export async function POST(req: NextRequest, ctx: Ctx): Promise<Response> {
  const { chave } = await ctx.params;
  if (await passouDoLimite(chave, req.headers, "conversa", 5)) {
    return respostaJson({ erro: "muitos_pedidos" }, 429, { "Retry-After": "60" });
  }
  const admin = createAdminClient();
  const sessao = await sessaoPelaChave(admin, chave);
  if (!sessao) return respostaJson({ erro: "nao_encontrado" }, 404);

  const form = formularioSchema.safeParse(await req.json().catch(() => null));
  if (!form.success) return respostaJson({ erro: "dados_invalidos" }, 422);

  try {
    const r = await abrirConversaDoVisitante(admin, sessao, form.data);
    if (!r.ok) {
      const status = r.motivo === "telefone_invalido" ? 422 : r.motivo === "contato_bloqueado" ? 403 : 500;
      return respostaJson({ erro: r.motivo }, status);
    }
    return respostaJson({ visitante: r.segredo }, 201);
  } catch (err) {
    logger.error("[chat-do-site] abertura da conversa falhou", {
      error: (err instanceof Error ? err.message : String(err)).slice(0, 160),
    });
    return respostaJson({ erro: "falha" }, 500);
  }
}
