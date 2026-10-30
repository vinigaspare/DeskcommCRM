/**
 * GET /api/v1/equipe/pessoas/[id]/foto — a foto de perfil de um colega.
 *
 * Nautilus. O bucket `team-photos` é privado: a foto só sai por aqui, e só para
 * quem é da mesma empresa que a pessoa da foto (ou para ela mesma). Colega de
 * outra empresa, pessoa sem foto e id inventado dão o mesmo 404. O caminho lido
 * do metadata é conferido contra o id antes de baixar (`fotoPertenceAPessoa`).
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { BUCKET_DAS_FOTOS_DA_EQUIPE, fotoPertenceAPessoa, mimeDaFotoDaEquipe } from "@/lib/equipe/foto";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const FORMA_DO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "team" });
  if (!authz.ok) return authz.response;
  const { id } = await params;
  const naoEncontrada = () => fail("not_found", "Foto não encontrada.", 404, { requestId });
  if (!FORMA_DO_ID.test(id)) return naoEncontrada();
  const pessoa = id.toLowerCase();
  const admin = createAdminClient();

  if (pessoa !== authz.user.id.toLowerCase()) {
    const { data: vinculo } = await admin
      .from("user_organizations")
      .select("user_id")
      .eq("organization_id", authz.org.orgId)
      .eq("user_id", pessoa)
      .is("revoked_at", null)
      .maybeSingle();
    if (!vinculo) return naoEncontrada();
  }

  const { data: lida } = await admin.auth.admin.getUserById(pessoa);
  const caminho = lida?.user?.user_metadata?.avatar_path;
  if (!fotoPertenceAPessoa(caminho, pessoa)) return naoEncontrada();

  const { data: arquivo, error } = await admin.storage.from(BUCKET_DAS_FOTOS_DA_EQUIPE).download(caminho);
  if (error || !arquivo) return naoEncontrada();
  return new Response(await arquivo.arrayBuffer(), {
    status: 200,
    headers: {
      "content-type": mimeDaFotoDaEquipe(caminho),
      // Privado: a foto não fica em cache compartilhado. O `?v=` da tela troca a
      // cada foto nova, então guardar um dia no navegador não prende a antiga.
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
    },
  });
}
