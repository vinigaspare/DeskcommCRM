/**
 * Webhook de Meta Lead Ads (Nautilus, Bloco 5.3).
 *
 * GET: o aperto de mão da Meta (`hub.challenge`), com o token de verificação do
 * app da Meta da instalação, o mesmo do WhatsApp oficial.
 * POST: o aviso `leadgen` (objeto `page`), assinado com o segredo do app. Para
 * cada aviso: a página aponta a fonte de captação (`webhook_sources.meta_page_id`),
 * o lead é lido na Graph com a conexão da Meta que a empresa já tem, e as
 * respostas entram pela rota de captação de sempre, assinadas com o segredo da
 * fonte (o mesmo caminho de qualquer formulário: contato, negócio, duplicidade
 * pelo id do lead, histórico e toque `lead_ads`).
 *
 * Responde 200 mesmo quando um lead não entra (página sem fonte, conexão
 * faltando): a Meta reentrega o que não recebe 2xx, e reentregar não conserta
 * configuração. O motivo fica no log. Assinatura errada é 401.
 */
import { createHmac, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { POST as captar } from "@/app/api/v1/webhooks/in/[token]/route";
import { fail, ok } from "@/lib/api/wrappers";
import { appDaMeta } from "@/lib/channels/meta/app";
import { verificationChallenge, verifyMetaSignature } from "@/lib/channels/meta/webhook";
import { logger } from "@/lib/logger";
import { empresaAnonimizada } from "@/lib/organizacao/operante";
import { lerCredencial } from "@/lib/plataformas-de-anuncio/credenciais";
import { lerCredencialDeLeitura } from "@/lib/plataformas-de-anuncio/credenciais-de-leitura";
import { avisosDeLead, corpoDaCaptacao, lerLeadDaMeta, type AvisoDeLead } from "@/lib/plataformas-de-anuncio/meta/lead-ads";
import { createAdminClient } from "@/lib/supabase/admin";
import { HEADER_ASSINATURA_DE_ENTRADA } from "@/lib/webhooks/assinatura";
import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const { verifyToken } = await appDaMeta();
  const challenge = verificationChallenge(req.nextUrl.searchParams, verifyToken ?? "");
  if (challenge === null) return new NextResponse("forbidden", { status: 403 });
  return new NextResponse(challenge, { status: 200, headers: { "content-type": "text/plain" } });
}

type Desfecho = { leadgen_id: string; resultado: string; lead_id?: string };

type Admin = ReturnType<typeof createAdminClient>;

/** O token da Meta da empresa: a conexão de leitura (custos) ou, sem ela, a de conversões. */
async function tokenDaEmpresa(admin: Admin, organizationId: string): Promise<string | null> {
  const leitura = await lerCredencialDeLeitura(admin, organizationId, "meta_ads");
  if (leitura.ok) return leitura.credencial.accessToken;
  const conversao = await lerCredencial(admin, organizationId, "meta_ads", { exigirAcaoDeVenda: false });
  return conversao.ok ? conversao.credencial.accessToken : null;
}

async function processar(admin: Admin, aviso: AvisoDeLead, origem: string): Promise<Desfecho> {
  const base = { leadgen_id: aviso.leadgenId };
  const { data: fonte, error } = await admin
    .from("webhook_sources")
    .select("id, organization_id, path_token, secret_encrypted")
    .eq("meta_page_id", aviso.pageId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) return { ...base, resultado: "leitura_da_fonte_falhou" };
  if (!fonte) {
    logger.warn("[meta-lead-ads] página sem fonte de captação", { page_id: aviso.pageId });
    return { ...base, resultado: "pagina_sem_fonte" };
  }
  const organizationId = fonte.organization_id as string;
  // Empresa anonimizada é lápide: o lead não é lido nem gravado.
  if (await empresaAnonimizada(admin, organizationId)) return { ...base, resultado: "empresa_anonimizada" };
  const token = await tokenDaEmpresa(admin, organizationId);
  if (!token) {
    logger.warn("[meta-lead-ads] empresa sem conexão da Meta", { organizationId, page_id: aviso.pageId });
    return { ...base, resultado: "sem_conexao_da_meta" };
  }
  const lido = await lerLeadDaMeta(token, aviso.leadgenId);
  if (!lido.ok) return { ...base, resultado: `leitura_do_lead:${lido.falha}` };

  const corpo = JSON.stringify(corpoDaCaptacao(lido.dados, aviso.pageId));
  const headers = new Headers({ "content-type": "application/json", "user-agent": "Meta Lead Ads (Nautilus)" });
  if (fonte.secret_encrypted) {
    const segredo = await decryptWebhookSecret(admin, fonte.secret_encrypted as unknown as string);
    if (!segredo) return { ...base, resultado: "cifra_indisponivel" };
    headers.set(HEADER_ASSINATURA_DE_ENTRADA, createHmac("sha256", segredo).update(corpo).digest("hex"));
  }
  const resposta = await captar(
    new Request(new URL(`/api/v1/webhooks/in/${fonte.path_token}`, origem), {
      method: "POST",
      headers,
      body: corpo,
    }) as unknown as NextRequest,
    { params: Promise.resolve({ token: fonte.path_token as string }) },
  );
  const json = (await resposta.json().catch(() => null)) as { data?: { lead_id?: string } } | null;
  return {
    ...base,
    resultado: resposta.ok ? "captado" : `captacao_${resposta.status}`,
    ...(json?.data?.lead_id ? { lead_id: json.data.lead_id } : {}),
  };
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const requestId = randomUUID();
  const rawBody = await req.text();
  const { appSecret } = await appDaMeta();
  if (!verifyMetaSignature(rawBody, req.headers.get("x-hub-signature-256"), appSecret ?? "")) {
    return fail("unauthorized", "invalid_signature", 401, { requestId });
  }
  let corpo: unknown;
  try {
    corpo = JSON.parse(rawBody);
  } catch {
    return fail("invalid_request", "invalid_json", 400, { requestId });
  }

  const admin = createAdminClient();
  const desfechos: Desfecho[] = [];
  for (const aviso of avisosDeLead(corpo)) {
    try {
      desfechos.push(await processar(admin, aviso, req.nextUrl.origin));
    } catch (erro) {
      logger.error("[meta-lead-ads] lead não processado", {
        request_id: requestId,
        leadgen_id: aviso.leadgenId,
        detalhe: erro instanceof Error ? erro.message.slice(0, 200) : String(erro).slice(0, 200),
      });
      desfechos.push({ leadgen_id: aviso.leadgenId, resultado: "erro" });
    }
  }
  if (desfechos.some((d) => d.resultado !== "captado"))
    logger.warn("[meta-lead-ads] avisos sem captação", { request_id: requestId, desfechos });
  return ok({ desfechos }, { requestId });
}
