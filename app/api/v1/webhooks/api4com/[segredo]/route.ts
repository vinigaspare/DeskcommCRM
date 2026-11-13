/**
 * POST /api/v1/webhooks/api4com/[segredo] — os avisos da ligação da IA pela
 * API4COM (Nautilus 6.6, Fase A).
 *
 * A API4COM não assina o aviso: quem autentica é o segredo no caminho
 * (`API4COM_WEBHOOK_SECRET`), comparado em tempo constante. Segredo errado ou
 * vazio: 404, como se a rota não existisse. O aviso vira dado na ligação
 * (`lib/voice/api4com/aviso.ts`).
 *
 * Responde 200 também para aviso que não casa (outro gateway, ligação apagada,
 * empresa anonimizada, que não grava nada):
 * sem 200 a API4COM repete uma vez, e repetir não faz casar. 500 só quando o
 * banco falhou, para a repetição ter chance.
 *
 * O aviso traz o número discado e o link da gravação: nada disso vai para log.
 */
import { type NextRequest } from "next/server";

import { timingSafeStringEqual } from "@/lib/auth/cron-auth";
import { passouDoLimite } from "@/lib/channels/site/http";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { empresaAnonimizada } from "@/lib/organizacao/operante";
import { createAdminClient } from "@/lib/supabase/admin";
import { aplicarAvisoDaApi4com, avisoDaApi4comSchema } from "@/lib/voice/api4com/aviso";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface Ctx {
  params: Promise<{ segredo: string }>;
}

const naoEncontrado = () => Response.json({ error: { code: "not_found", message: "não encontrado" } }, { status: 404 });

export async function POST(req: NextRequest, ctx: Ctx): Promise<Response> {
  const { segredo } = await ctx.params;
  if (!env.API4COM_WEBHOOK_SECRET || !timingSafeStringEqual(segredo, env.API4COM_WEBHOOK_SECRET)) return naoEncontrado();
  // Duas ligações por minuto por ramal já é muito; 120 avisos por minuto só
  // estoura com alguém martelando o endereço.
  if (await passouDoLimite("api4com", req.headers, "webhook", 120)) {
    return Response.json({ error: { code: "rate_limited", message: "muitos pedidos" } }, { status: 429, headers: { "Retry-After": "60" } });
  }

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return Response.json({ error: { code: "validation_error", message: "corpo inválido" } }, { status: 400 });
  }
  const aviso = avisoDaApi4comSchema.safeParse(corpo);
  if (!aviso.success) {
    logger.warn("[webhooks/api4com] aviso fora do formato", { campos: aviso.error.issues.map((i) => i.path.join(".")).slice(0, 8) });
    return Response.json({ error: { code: "validation_error", message: "aviso fora do formato" } }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    // Empresa anonimizada é lápide: o aviso (número discado, gravação) não é gravado.
    const empresa = aviso.data.metadata?.empresa;
    if (typeof empresa === "string" && (await empresaAnonimizada(admin, empresa))) {
      return Response.json({ data: { desfecho: "empresa_anonimizada" } });
    }
    const desfecho = await aplicarAvisoDaApi4com(admin, aviso.data, {
      gateway: env.API4COM_GATEWAY,
      agora: new Date(),
    });
    logger.info("[webhooks/api4com] aviso", { tipo: aviso.data.eventType, desfecho, ligacao: aviso.data.metadata?.ligacao ?? null });
    return Response.json({ data: { desfecho } });
  } catch (erro) {
    logger.error("[webhooks/api4com] aviso não aplicado", {
      tipo: aviso.data.eventType,
      error: (erro instanceof Error ? erro.message : String(erro)).slice(0, 200),
    });
    return Response.json({ error: { code: "internal_error", message: "aviso não aplicado" } }, { status: 500 });
  }
}
