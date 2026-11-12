/**
 * GET /api/v1/calls/[id]/gravacao — o áudio da ligação, pelo servidor.
 *
 * A API4COM manda o endereço da gravação no aviso e na lista de chamadas, e ele
 * abre sem senha: por isso o endereço não vai ao navegador nem a log. O servidor
 * busca o áudio e repassa a quem pode ouvir: quem fez a ligação, ou gerente para
 * cima. Só sai para o host da gravação da API4COM, em https.
 *
 * O `Range` passa adiante para o player conseguir pular no áudio. O listener
 * redireciona para o servidor de arquivos da API4COM (`buscarGravacao`).
 */
import { randomUUID } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { roleAtLeast } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { buscarGravacao, enderecoDaGravacao } from "@/lib/voice/api4com/cliente";
import { VALIDADE_DO_LINK_DE_MIDIA_S } from "@/lib/messaging/media/link-temporario";
import { isMediaPathInOrganization } from "@/lib/messaging/media/upload-validation";
import { BUCKET_DAS_GRAVACOES, lerGravacaoNoCrm } from "@/lib/voice/transcricao/transcrever";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "voice_calls" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await ctx.params;
  const naoTem = () => fail("not_found", t("Esta ligação não tem gravação."), 404, { requestId });
  if (!z.string().uuid().safeParse(id).success) return naoTem();

  const { data } = await createAdminClient()
    .from("voice_calls")
    .select("owner_user_id, metadata, contact:contacts(is_personal)")
    .eq("id", id)
    .eq("organization_id", authz.org.orgId)
    .maybeSingle();
  const l = data as { owner_user_id: string | null; metadata: { api4com?: { gravacao?: unknown }; gravacao_crm?: unknown } | null; contact: { is_personal?: boolean | null } | null } | null;
  if (!l) return naoTem();
  const dono = l.owner_user_id === authz.user.id;
  // Contato pessoal some de Chamadas para quem não fez a ligação.
  if (!dono && (!roleAtLeast(authz.org.role, "manager") || l.contact?.is_personal)) return naoTem();
  // O áudio guardado no CRM vem primeiro: é a cópia da empresa, e a única que
  // existe na ligação pelo WhatsApp. Link assinado de vida curta, como a mídia
  // das conversas.
  const noCrm = lerGravacaoNoCrm(l.metadata);
  if (noCrm && isMediaPathInOrganization(noCrm.caminho, authz.org.orgId)) {
    const { data: assinado } = await createAdminClient().storage.from(BUCKET_DAS_GRAVACOES).createSignedUrl(noCrm.caminho, VALIDADE_DO_LINK_DE_MIDIA_S);
    if (assinado?.signedUrl) {
      const r = NextResponse.redirect(assinado.signedUrl, 302);
      r.headers.set("X-Request-Id", requestId);
      r.headers.set("Cache-Control", "private, no-store");
      return r;
    }
  }
  const url = enderecoDaGravacao(l.metadata?.api4com?.gravacao);
  if (!url) return naoTem();

  let resposta: Response;
  try {
    resposta = await buscarGravacao(url, req.headers.get("range"));
  } catch (err) {
    logger.warn("[calls/gravacao] gravação não buscada", { error: err instanceof Error ? err.name : "erro" });
    return fail("upstream_error", t("Não deu para buscar a gravação agora. Tente de novo."), 502, { requestId });
  }
  // A gravação leva alguns minutos para ficar pronta depois do fim.
  if (resposta.status === 404) return fail("not_found", t("A gravação ainda não ficou pronta. Tente de novo em alguns minutos."), 404, { requestId });
  if (!resposta.ok || !resposta.body) return fail("upstream_error", t("Não deu para buscar a gravação agora. Tente de novo."), 502, { requestId });

  const cabecalhos = new Headers({
    "Content-Type": resposta.headers.get("content-type")?.startsWith("audio/") ? resposta.headers.get("content-type")! : "audio/mpeg",
    "Cache-Control": "private, no-store",
    "X-Request-Id": requestId,
  });
  for (const h of ["content-length", "content-range", "accept-ranges"]) {
    const v = resposta.headers.get(h);
    if (v) cabecalhos.set(h, v);
  }
  return new Response(resposta.body, { status: resposta.status === 206 ? 206 : 200, headers: cabecalhos });
}
