import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST   /api/v1/perfil/foto — sobe a foto de perfil de quem está logado
 *        (multipart `file`, JPG ou PNG, até 2 MB).
 * DELETE /api/v1/perfil/foto — tira a foto (e o link antigo do perfil, se houver).
 *
 * Nautilus. O formulário do perfil dizia "upload em breve": é este. A ordem é a
 * do logo da marca: tamanho antes de ler, tipo pelos BYTES (`farejarTipo`, nunca
 * o `file.type`), caminho gerado aqui (`<user_id>/<uuid>.<ext>`), sobe, grava o
 * caminho no metadata e só então apaga a foto anterior. O metadata guarda o
 * caminho, não a URL; a tela chega na foto por `fotoDoPerfil`.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { fail, ok } from "@/lib/api/wrappers";
import { invalidarUsuario } from "@/lib/auth/cache-curto";
import { requireRole } from "@/lib/auth/require-role";
import { extensaoDe, farejarTipo } from "@/lib/branding/logo-arquivo";
import {
  BUCKET_DAS_FOTOS_DA_EQUIPE,
  TAMANHO_MAXIMO_DA_FOTO_DA_EQUIPE,
  enderecoDaFoto,
  fotoPertenceAPessoa,
} from "@/lib/equipe/foto";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** 10 trocas de foto por pessoa a cada 5 minutos, como o logo. */
const TETO_POR_PESSOA = 10;
const JANELA_SEGUNDOS = 300;

/** O caminho que o metadata guarda hoje, lido do Auth e não do pedido. */
async function caminhoAtual(userId: string): Promise<string | null> {
  const { data } = await createAdminClient().auth.admin.getUserById(userId);
  const caminho = data?.user?.user_metadata?.avatar_path;
  return fotoPertenceAPessoa(caminho, userId) ? caminho : null;
}

/** Apaga só arquivo DESTA pessoa. Falhar aqui deixa um órfão, não uma foto quebrada. */
async function apagar(userId: string, caminho: string | null, requestId: string): Promise<void> {
  if (!caminho || !fotoPertenceAPessoa(caminho, userId)) return;
  const { error } = await createAdminClient().storage.from(BUCKET_DAS_FOTOS_DA_EQUIPE).remove([caminho]);
  if (error) logger.warn("[perfil/foto] remoção da foto antiga falhou", { detalhe: error.message, requestId });
}

async function gravarNoPerfil(dados: Record<string, string | null>): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data: dados });
  return !error;
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "profile" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const userId = authz.user.id.toLowerCase();

  const limite = await checkRateLimit(`perfil-foto:${userId}`, TETO_POR_PESSOA, JANELA_SEGUNDOS);
  if (!limite.allowed) {
    return fail("rate_limited", t("Muitas trocas de foto. Espere alguns minutos."), 429, { requestId });
  }

  const declarado = Number(req.headers.get("content-length") ?? 0);
  if (declarado > TAMANHO_MAXIMO_DA_FOTO_DA_EQUIPE + 1_048_576) {
    return fail("payload_too_large", t("A foto precisa ter até 2 MB."), 413, { requestId });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return fail("validation_failed", t("Campo 'file' (multipart) obrigatório."), 422, { requestId });
  }
  if (file.size > TAMANHO_MAXIMO_DA_FOTO_DA_EQUIPE) {
    return fail("payload_too_large", t("A foto precisa ter até 2 MB."), 413, { requestId });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const tipo = farejarTipo(bytes);
  if (!tipo) {
    return fail("unsupported_media_type", t("A foto precisa ser JPG ou PNG."), 415, {
      requestId,
      details: { content_type_declarado: file.type || null },
    });
  }

  const anterior = await caminhoAtual(userId);
  const caminho = `${userId}/${randomUUID()}.${extensaoDe(tipo)}`;
  const { error: erroUp } = await createAdminClient()
    .storage.from(BUCKET_DAS_FOTOS_DA_EQUIPE)
    .upload(caminho, bytes, { contentType: tipo, upsert: false });
  if (erroUp) {
    logger.error("[perfil/foto] upload falhou", { detalhe: erroUp.message, requestId });
    return fail("internal_error", "Erro ao subir a foto.", 500, { requestId });
  }
  if (!(await gravarNoPerfil({ avatar_path: caminho }))) {
    await apagar(userId, caminho, requestId);
    return fail("internal_error", "Erro ao salvar a foto.", 500, { requestId });
  }
  invalidarUsuario(authz.user.id);
  await apagar(userId, anterior, requestId);

  void audit({
    action: "profile.photo_updated",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "user",
    resourceId: authz.user.id,
    requestId,
  });
  return ok({ avatar_url: enderecoDaFoto(userId, caminho) }, { requestId });
}

export async function DELETE(_req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "profile" });
  if (!authz.ok) return authz.response;
  const userId = authz.user.id.toLowerCase();

  const anterior = await caminhoAtual(userId);
  if (!(await gravarNoPerfil({ avatar_path: null, avatar_url: null }))) {
    return fail("internal_error", "Erro ao tirar a foto.", 500, { requestId });
  }
  invalidarUsuario(authz.user.id);
  await apagar(userId, anterior, requestId);

  void audit({
    action: "profile.photo_removed",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "user",
    resourceId: authz.user.id,
    requestId,
  });
  return ok({ avatar_url: null }, { requestId });
}
