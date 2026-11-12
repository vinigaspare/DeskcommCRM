/**
 * POST /api/v1/voice/calls/[id]/gravacao — o navegador de quem fez a ligação
 * pelo WhatsApp manda o áudio dela (agent+).
 *
 * O WaCalls não grava: o áudio das duas pontas passa pelo navegador de quem
 * ligou, que o grava em estéreo (equipe à esquerda, cliente à direita) e manda
 * aqui quando a ligação termina. Só vale com "Gravar e transcrever" ligado na
 * empresa, só para a ligação da própria pessoa, e uma vez só. O arquivo vai para
 * a pasta da empresa, e a rodada `transcricao-de-ligacoes` faz o texto.
 */
import { randomUUID } from "node:crypto";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { MAX_MEDIA_BYTES } from "@/lib/messaging/media/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { lerConfigDaTranscricao } from "@/lib/voice/transcricao/config";
import { BUCKET_DAS_GRAVACOES, caminhoDaGravacao, ehAudioDaLigacao, lerGravacaoNoCrm, type GravacaoNoCrm } from "@/lib/voice/transcricao/transcrever";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TIPOS_ACEITOS = new Set(["audio/webm", "audio/ogg"]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "voice_calls" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;
  const orgId = authz.org.orgId;

  const admin = createAdminClient();
  const [{ data: org }, { data: linha }] = await Promise.all([
    admin.from("organizations").select("settings").eq("id", orgId).maybeSingle(),
    admin.from("voice_calls").select("id, owner_user_id, provider, metadata").eq("organization_id", orgId).eq("id", id).maybeSingle(),
  ]);
  if (!lerConfigDaTranscricao((org as { settings?: unknown } | null)?.settings).ligada) {
    return fail("transcricao_desligada", t("A gravação das ligações está desligada nesta empresa."), 409, { requestId });
  }
  const l = linha as { id: string; owner_user_id: string | null; provider: string; metadata: Record<string, unknown> | null } | null;
  if (!l || l.provider !== "wacalls") return fail("not_found", t("Ligação não encontrada."), 404, { requestId });
  if (l.owner_user_id !== authz.user.id) return fail("forbidden", t("Só quem fez a ligação manda o áudio dela."), 403, { requestId });
  if (lerGravacaoNoCrm(l.metadata)) return ok({ guardada: false, motivo: "ja_existe" }, { requestId });

  const form = await req.formData().catch(() => null);
  const arquivo = form?.get("audio");
  if (!(arquivo instanceof Blob) || arquivo.size === 0) return fail("validation_failed", t("Áudio vazio."), 422, { requestId });
  const tipo = arquivo.type.split(";")[0]!.trim();
  if (!TIPOS_ACEITOS.has(tipo)) return fail("validation_failed", t("Formato de áudio não aceito."), 422, { requestId });
  if (arquivo.size > MAX_MEDIA_BYTES) return fail("payload_too_large", t("O áudio passou do tamanho máximo."), 413, { requestId });

  // O tipo declarado não basta: confere a assinatura do arquivo. Medido em
  // 12/11/2026, uma página HTML de erro chegou rotulada `audio/webm` e passava.
  const bytes = Buffer.from(await arquivo.arrayBuffer());
  if (!ehAudioDaLigacao(bytes, tipo)) return fail("validation_failed", t("Formato de áudio não aceito."), 422, { requestId });

  const gravacao: GravacaoNoCrm = {
    caminho: caminhoDaGravacao(orgId, id, "webm"),
    tipo,
    bytes: arquivo.size,
    guardada_em: new Date().toISOString(),
    origem: "navegador",
  };
  const { error: erroUpload } = await admin.storage
    .from(BUCKET_DAS_GRAVACOES)
    .upload(gravacao.caminho, bytes, { contentType: tipo, upsert: false });
  if (erroUpload) return fail("internal_error", t("Não deu para guardar o áudio."), 500, { requestId });
  const { error } = await admin
    .from("voice_calls")
    .update({ metadata: { ...(l.metadata ?? {}), gravacao_crm: gravacao } })
    .eq("organization_id", orgId)
    .eq("id", id);
  if (error) return fail("internal_error", error.message, 500, { requestId });

  void audit({
    action: "call_recording.uploaded",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "voice_calls",
    resourceId: id,
    requestId,
    metadata: { bytes: arquivo.size, tipo },
  });
  return ok({ guardada: true }, { requestId, status: 201 });
}
