/**
 * GET /api/v1/canal-instagram/retorno — a volta do login do Instagram (Nautilus).
 *
 * Pública: quem chega é o navegador vindo do Instagram, sem o cookie da sessão.
 * Por isso a empresa e a pessoa vêm do `state` ASSINADO, nunca da URL solta. E
 * o `state` só vale no navegador que iniciou (cookie de vínculo gravado pelo
 * `conectar`) e uma vez só (o nonce é queimado antes da troca do código).
 *
 * Troca o código por token, estende para 60 dias, lê a conta e grava a sessão
 * com o token cifrado. Uma conta fica ligada a uma empresa só: se já está em
 * outra, recusa. Depois assina a conta nos eventos e volta para a tela.
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { metadataInicialDoCanal } from "@/lib/ai/elegibilidade/pre-go-live";
import { audit } from "@/lib/audit";
import { CHANNEL_PROVIDER_INSTAGRAM } from "@/lib/channels/capabilities";
import { assinarConta, lerConta, tokenDeLongaDuracao, trocarCodigo } from "@/lib/channels/instagram/api";
import { appDoInstagram, chaveDoNonceDoLogin, lerEstado, urlDoRetorno } from "@/lib/channels/instagram/app";
import { NOME_DO_VINCULO, vinculoConfere } from "@/lib/agenda/google/vinculo";
import { supportCallbackWriteAllowed } from "@/lib/impersonate/support";
import { lerMetadataDoInstagram, type MetadataDoInstagram } from "@/lib/channels/instagram/conta";
import { lerLimiteEstourado } from "@/lib/cobranca/limites";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TELA = "/app/settings/instagram";

/** Só volta para a tela de Instagram do próprio app: nada de redirecionamento aberto. */
function destino(volta: string | null, resultado: string, motivo?: string): string {
  const base = env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  let url = new URL(`${base}${TELA}`);
  if (volta) {
    try {
      const v = new URL(volta);
      if (v.origin === new URL(base).origin && v.pathname === TELA) url = v;
    } catch {
      // volta inválida: fica a tela padrão
    }
  }
  url.searchParams.set("instagram", resultado);
  if (motivo) url.searchParams.set("motivo", motivo);
  return url.toString();
}

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const p = req.nextUrl.searchParams;
  const estado = lerEstado(p.get("state") ?? "");
  if (!estado) return NextResponse.redirect(destino(null, "erro", "estado_invalido"));
  // O navegador que volta é o que saiu. Antes da queima do nonce: queimar
  // primeiro daria a quem tem um `state` alheio como derrubar a volta legítima.
  if (!vinculoConfere(req.cookies.get(NOME_DO_VINCULO)?.value, estado.n, env.INTERNAL_SECRET)) {
    logger.warn("[canal-instagram/retorno] vínculo do navegador não confere", { org: estado.org });
    return NextResponse.redirect(destino(estado.volta, "erro", "navegador_diferente"));
  }
  if (p.get("error")) return NextResponse.redirect(destino(estado.volta, "cancelado"));
  const codigo = (p.get("code") ?? "").replace(/#_$/, "");
  if (!codigo) return NextResponse.redirect(destino(estado.volta, "erro", "sem_codigo"));
  const app = await appDoInstagram();
  if (!app) return NextResponse.redirect(destino(estado.volta, "erro", "app_nao_configurado"));
  if (!(await supportCallbackWriteAllowed(estado.org, estado.usuario, estado.sessao, "manager"))) {
    return NextResponse.redirect(destino(estado.volta, "erro", "estado_invalido"));
  }

  const admin = createAdminClient();

  // O retorno vale UMA vez: o nonce é queimado antes da troca do código, na
  // mesma tabela dos retornos do Google e da Nuvemshop. Qualquer erro recusa.
  const { error: erroDoNonce } = await admin.from("calendar_oauth_nonces").insert({
    nonce: chaveDoNonceDoLogin(estado.n),
    organization_id: estado.org,
    user_id: estado.usuario,
    expira_em: new Date(estado.exp).toISOString(),
  });
  if (erroDoNonce) return NextResponse.redirect(destino(estado.volta, "erro", "estado_invalido"));

  try {
    const curto = await trocarCodigo(app, await urlDoRetorno(), codigo);
    const longo = await tokenDeLongaDuracao(app.appSecret, curto.token);
    const conta = await lerConta(longo.token);

    const { data: emOutra } = await admin
      .from("channel_sessions")
      .select("organization_id")
      .eq("provider", CHANNEL_PROVIDER_INSTAGRAM)
      .eq("instagram_account_id", conta.id)
      .is("archived_at", null)
      .neq("organization_id", estado.org)
      .limit(1)
      .maybeSingle();
    if (emOutra) return NextResponse.redirect(destino(estado.volta, "erro", "conta_em_outra_empresa"));

    const cifrado = await encryptWebhookSecret(admin, longo.token);
    if (!cifrado) throw new Error("cifra indisponível");
    const agora = new Date().toISOString();

    const { data: existente } = await admin
      .from("channel_sessions")
      .select("id, metadata")
      .eq("organization_id", estado.org)
      .eq("provider", CHANNEL_PROVIDER_INSTAGRAM)
      .is("archived_at", null)
      .limit(1)
      .maybeSingle();
    const anterior = existente as { id: string; metadata: Record<string, unknown> | null } | null;
    const instagram: MetadataDoInstagram = {
      ...lerMetadataDoInstagram(anterior?.metadata),
      usuario: conta.usuario,
      nome: conta.nome,
      foto: conta.foto,
      idDoLogin: curto.contaId || null,
      conectadoEm: agora,
      erro: null,
    };
    const colunas = {
      instagram_account_id: conta.id,
      instagram_token_encrypted: cifrado,
      instagram_token_expira_em: longo.expiraEm.toISOString(),
      instagram_token_renovado_em: agora,
      display_name: `@${conta.usuario}`,
      status: "WORKING",
      status_reason: null,
    };

    let id: string;
    if (anterior) {
      const { error } = await admin
        .from("channel_sessions")
        .update({ ...colunas, metadata: { ...(anterior.metadata ?? {}), instagram } })
        .eq("organization_id", estado.org)
        .eq("id", anterior.id);
      if (error) throw new Error(error.message);
      id = anterior.id;
    } else {
      const segredo = await encryptWebhookSecret(admin, randomUUID());
      if (!segredo) throw new Error("cifra indisponível");
      const { data, error } = await admin
        .from("channel_sessions")
        .insert({
          organization_id: estado.org,
          provider: CHANNEL_PROVIDER_INSTAGRAM,
          ...colunas,
          webhook_secret_encrypted: segredo,
          metadata: { ...metadataInicialDoCanal(), instagram },
          created_by: estado.usuario,
        })
        .select("id")
        .single();
      if (lerLimiteEstourado(error)) return NextResponse.redirect(destino(estado.volta, "erro", "limite_do_plano"));
      if (error?.code === "23505") return NextResponse.redirect(destino(estado.volta, "erro", "conta_em_outra_empresa"));
      if (error || !data) throw new Error(error?.message ?? "insert_failed");
      id = (data as { id: string }).id;
    }

    // Sem a assinatura a conta conecta mas não recebe nada: o erro fica na tela.
    try {
      const { assinados } = await assinarConta(longo.token);
      instagram.assinados = assinados;
    } catch (err) {
      instagram.erro = `assinatura: ${err instanceof Error ? err.message.slice(0, 200) : "falhou"}`;
    }
    const { data: atual } = await admin
      .from("channel_sessions")
      .select("metadata")
      .eq("organization_id", estado.org)
      .eq("id", id)
      .single();
    await admin
      .from("channel_sessions")
      .update({ metadata: { ...((atual as { metadata: Record<string, unknown> } | null)?.metadata ?? {}), instagram } })
      .eq("organization_id", estado.org)
      .eq("id", id);

    void audit({
      action: "instagram_channel.connected",
      actorUserId: estado.usuario,
      organizationId: estado.org,
      resourceType: "channel_session",
      resourceId: id,
      requestId,
      metadata: { usuario: conta.usuario, assinado: !instagram.erro },
    });
    return NextResponse.redirect(destino(estado.volta, "conectado"));
  } catch (err) {
    logger.error("[canal-instagram/retorno] login não concluído", {
      org: estado.org,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
    });
    return NextResponse.redirect(destino(estado.volta, "erro", "meta_recusou"));
  }
}
