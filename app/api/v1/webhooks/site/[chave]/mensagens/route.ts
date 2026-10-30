/**
 * GET  /api/v1/webhooks/site/[chave]/mensagens — o widget busca a conversa (Nautilus).
 * POST /api/v1/webhooks/site/[chave]/mensagens — o visitante manda uma mensagem.
 *
 * Os dois exigem o segredo do navegador no cabeçalho `x-visitante`, conferido
 * contra o hash gravado (`lib/channels/site/visitante.ts`). Sem ele, 401: a
 * chave do canal sozinha não abre conversa de ninguém.
 */
import { type NextRequest } from "next/server";

import { CABECALHO_DO_VISITANTE, passouDoLimite, preflight, respostaJson } from "@/lib/channels/site/http";
import {
  mensagemSchema,
  mensagensParaOWidget,
  receberMensagemDoVisitante,
  sessaoPelaChave,
  visitantePeloSegredo,
} from "@/lib/channels/site/visitante";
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

async function visitanteDoPedido(req: NextRequest, chave: string) {
  const admin = createAdminClient();
  const sessao = await sessaoPelaChave(admin, chave);
  if (!sessao) return { ok: false as const, resposta: respostaJson({ erro: "nao_encontrado" }, 404) };
  const visitante = await visitantePeloSegredo(admin, sessao, req.headers.get(CABECALHO_DO_VISITANTE));
  if (!visitante) return { ok: false as const, resposta: respostaJson({ erro: "visitante_desconhecido" }, 401) };
  return { ok: true as const, admin, visitante };
}

export async function GET(req: NextRequest, ctx: Ctx): Promise<Response> {
  const { chave } = await ctx.params;
  if (await passouDoLimite(chave, req.headers, "ler", 60)) {
    return respostaJson({ erro: "muitos_pedidos" }, 429, { "Retry-After": "60" });
  }
  const r = await visitanteDoPedido(req, chave);
  if (!r.ok) return r.resposta;
  const depois = new URL(req.url).searchParams.get("depois");
  return respostaJson({ mensagens: await mensagensParaOWidget(r.admin, r.visitante, depois) });
}

export async function POST(req: NextRequest, ctx: Ctx): Promise<Response> {
  const { chave } = await ctx.params;
  if (await passouDoLimite(chave, req.headers, "escrever", 20)) {
    return respostaJson({ erro: "muitos_pedidos" }, 429, { "Retry-After": "60" });
  }
  const r = await visitanteDoPedido(req, chave);
  if (!r.ok) return r.resposta;
  const corpo = mensagemSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return respostaJson({ erro: "dados_invalidos" }, 422);
  try {
    const m = await receberMensagemDoVisitante(r.admin, r.visitante, corpo.data.texto);
    return respostaJson({ id: m.id, em: m.sent_at }, 201);
  } catch (err) {
    logger.error("[chat-do-site] mensagem do visitante falhou", {
      error: (err instanceof Error ? err.message : String(err)).slice(0, 160),
    });
    return respostaJson({ erro: "falha" }, 500);
  }
}
