import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/chat-da-equipe/canais/[id]/anexos — manda mensagem com arquivo
 *      (multipart: `file` de 1 a 5 vezes, `corpo` e `resposta_a` opcionais).
 *
 * Nautilus. Foto, PDF ou arquivo comum, até 10 MB cada. O tipo sai dos BYTES
 * (`tipoDoAnexo`): imagem e PDF reconhecidos pela assinatura, o resto guardado
 * como `.bin` e sempre baixado. O caminho é gerado aqui
 * (`<org>/<canal>/<uuid>.<ext>`), no bucket privado `team-chat-files`, e só sobe
 * depois de o canal estar conferido. A regra da mensagem é a mesma do texto
 * (`publicarMensagem`); se ela não for gravada, os arquivos saem do bucket.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { publicarMensagem } from "@/lib/chat-da-equipe/publicar";
import {
  BUCKET_DOS_ANEXOS,
  MAX_ANEXOS,
  TAMANHO_MAXIMO_DO_ANEXO,
  mensagemParaTela,
  nomeSeguroDoArquivo,
  tipoDoAnexo,
  type AnexoGuardado,
} from "@/lib/chat-da-equipe/regras";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const camposSchema = z.object({
  corpo: z
    .string()
    .max(4000)
    .transform((v) => v.trim()),
  resposta_a: z.string().uuid().nullable(),
});

export async function POST(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;
  const orgId = authz.org.orgId;

  // Recusa pelo tamanho declarado ANTES de ler o corpo; o tamanho de cada
  // arquivo, abaixo, é a conferência que vale.
  const declarado = Number(req.headers.get("content-length") ?? 0);
  if (declarado > MAX_ANEXOS * TAMANHO_MAXIMO_DO_ANEXO + 1_048_576) {
    return fail("payload_too_large", t("Cada arquivo pode ter até 10 MB."), 413, { requestId });
  }
  const form = await req.formData().catch(() => null);
  const arquivos = (form?.getAll("file") ?? []).filter((f): f is File => f instanceof File);
  if (arquivos.length === 0) {
    return fail("validation_failed", t("Campo 'file' (multipart) obrigatório."), 422, {
      requestId,
    });
  }
  if (arquivos.length > MAX_ANEXOS) {
    return fail("validation_failed", t("No máximo 5 arquivos por mensagem."), 422, { requestId });
  }
  if (arquivos.some((f) => f.size > TAMANHO_MAXIMO_DO_ANEXO)) {
    return fail("payload_too_large", t("Cada arquivo pode ter até 10 MB."), 413, { requestId });
  }
  const resposta = form?.get("resposta_a");
  const campos = camposSchema.safeParse({
    corpo: typeof form?.get("corpo") === "string" ? form.get("corpo") : "",
    resposta_a: typeof resposta === "string" && resposta ? resposta : null,
  });
  if (!campos.success) return fail("validation_failed", t("Dados inválidos."), 422, { requestId });

  const admin = createAdminClient();
  const bucket = () => admin.storage.from(BUCKET_DOS_ANEXOS);
  const descartar = async (anexos: AnexoGuardado[]) => {
    const { error } = await bucket().remove(anexos.map((a) => a.caminho));
    if (error) logger.warn("[chat/anexos] remoção falhou", { detalhe: error.message, requestId });
  };

  const r = await publicarMensagem(
    admin,
    { orgId, userId: authz.user.id, nome: authz.user.full_name ?? null, idioma: authz.user.idioma },
    {
      canalId: id,
      corpo: campos.data.corpo,
      respostaA: campos.data.resposta_a,
      requestId,
      descartar,
      // Só chega aqui com o canal conferido: o caminho leva a org da sessão e o canal visível.
      anexos: async (canal) => {
        const subidos: AnexoGuardado[] = [];
        for (const arquivo of arquivos) {
          const bytes = new Uint8Array(await arquivo.arrayBuffer());
          const { tipo, ext } = tipoDoAnexo(bytes);
          const caminho = `${orgId.toLowerCase()}/${canal.id.toLowerCase()}/${randomUUID()}.${ext}`;
          const { error } = await bucket().upload(caminho, bytes, {
            contentType: tipo,
            upsert: false,
          });
          if (error) {
            logger.error("[chat/anexos] upload falhou", { detalhe: error.message, requestId });
            if (subidos.length > 0) await descartar(subidos);
            return fail("internal_error", "Erro ao subir o arquivo.", 500, { requestId });
          }
          subidos.push({
            caminho,
            nome: nomeSeguroDoArquivo(arquivo.name),
            tipo,
            tamanho: arquivo.size,
          });
        }
        return subidos;
      },
    },
  );
  if ("recusa" in r) return r.recusa;
  return ok(
    { ...mensagemParaTela(r.mensagem), respostas: 0, ultima_resposta_em: null },
    { requestId, status: 201 },
  );
}
