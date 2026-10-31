/**
 * GET /api/v1/canal-instagram/posts — os posts e reels mais recentes da conta
 * do Instagram conectada (Nautilus, Fase 3). Alimenta o seletor de post do
 * gatilho de comentário. Só leitura; o token não sai do servidor.
 */
import { randomUUID } from "node:crypto";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { ErroDoInstagram, listarPosts } from "@/lib/channels/instagram/api";
import { contaDaEmpresa } from "@/lib/channels/instagram/conta";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "instagram_channel" });
  if (!authz.ok) return authz.response;
  const conta = await contaDaEmpresa(createAdminClient(), authz.org.orgId);
  if (!conta) return ok({ conectado: false, posts: [] }, { requestId });
  try {
    return ok({ conectado: true, usuario: conta.instagram.usuario ?? null, posts: await listarPosts(conta.token) }, { requestId });
  } catch (err) {
    const morto = err instanceof ErroDoInstagram && err.tokenMorto;
    return fail(
      morto ? "instagram_token_invalido" : "instagram_erro_da_meta",
      traduzir(morto ? "A Meta derrubou o acesso desta conta. Conecte de novo." : "O Instagram não respondeu. Tente de novo em instantes.", authz.user.idioma),
      502,
      { requestId },
    );
  }
}
