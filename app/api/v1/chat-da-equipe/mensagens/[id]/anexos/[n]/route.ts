/**
 * GET /api/v1/chat-da-equipe/mensagens/[id]/anexos/[n] — o arquivo n da mensagem.
 *
 * Nautilus. O bucket `team-chat-files` é privado: o arquivo só sai por aqui,
 * para quem enxerga a conversa (`mensagemVisivel`: mesma empresa e, na direta,
 * uma das duas pessoas). Mensagem apagada não serve mais nada. Imagem abre no
 * navegador; PDF e arquivo comum sempre vêm como download, para nada anexado
 * rodar na origem do CRM. O caminho lido do banco é conferido contra a
 * empresa e o canal antes de baixar.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import {
  BUCKET_DOS_ANEXOS,
  anexoPertenceAoCanal,
  ehImagemDoChat,
} from "@/lib/chat-da-equipe/regras";
import { mensagemVisivel } from "@/lib/chat-da-equipe/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string; n: string }>;
}

export async function GET(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const { id, n } = await params;
  const naoEncontrado = () => fail("not_found", "Arquivo não encontrado.", 404, { requestId });
  const indice = Number(n);
  if (!Number.isInteger(indice) || indice < 0) return naoEncontrado();

  const admin = createAdminClient();
  const achada = await mensagemVisivel(admin, authz.org.orgId, id, authz.user.id);
  if (!achada || achada.mensagem.apagada_em) return naoEncontrado();
  const anexo = achada.mensagem.anexos[indice];
  if (!anexo || !anexoPertenceAoCanal(anexo.caminho, authz.org.orgId, achada.canal.id))
    return naoEncontrado();

  const { data: arquivo, error } = await admin.storage
    .from(BUCKET_DOS_ANEXOS)
    .download(anexo.caminho);
  if (error || !arquivo) return naoEncontrado();

  const imagem = ehImagemDoChat(anexo.tipo);
  const nome = encodeURIComponent(anexo.nome);
  return new Response(await arquivo.arrayBuffer(), {
    status: 200,
    headers: {
      "content-type":
        imagem || anexo.tipo === "application/pdf" ? anexo.tipo : "application/octet-stream",
      "content-disposition": `${imagem ? "inline" : "attachment"}; filename*=UTF-8''${nome}`,
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
}
