/**
 * NAUTILUS (Fase 2 do plano de paridade com a 3C): a linha de telefone de cada
 * pessoa, para ligar pelo CRM.
 *
 * É o caminho que a API4COM documenta como "Integração utilizando Webphone
 * API4COM": cada pessoa cola o PRÓPRIO token (o plano, os limites e o webhook
 * são por usuário de lá), o CRM busca o ramal dela uma vez e guarda junto, e o
 * Webphone (a extensão do Chrome) atende sozinho a perna do ramal quando o CRM
 * pede a ligação.
 *
 * - `conectarLinha`: confere o token (`GET /users/me`), lê o ramal, cadastra o
 *   webhook quando há endereço público, e grava o token cifrado.
 * - `lerLinha`: o token decifrado, só no servidor.
 * - `desconectarLinha`: tira o webhook dela na API4COM e apaga a linha.
 *
 * O token não expira e liga em nome da pessoa: não vai ao navegador, a log nem
 * a mensagem de erro.
 */
import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { audit } from "@/lib/audit";
import { bufToBytea, byteaToBuffer, decryptKey, encryptKey } from "@/lib/crypto/aes_gcm";
import { urlPublicaUsavel } from "@/lib/escalacao/url-publica";
import { logger } from "@/lib/logger";

import { configurarWebhook, ErroDaApi4com, lerRamal, lerTitular, removerIntegracao } from "./cliente";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;
type Fetch = typeof fetch;

export const SITUACOES_DA_LINHA = ["ativa", "token_invalido"] as const;
export type SituacaoDaLinha = (typeof SITUACOES_DA_LINHA)[number];

/** O que a tela pode ver: nada do token além dos 4 últimos. */
export interface ResumoDaLinha {
  ramal: string;
  titular: string | null;
  token_last4: string;
  situacao: SituacaoDaLinha;
  avisos_em_tempo_real: boolean;
  verificada_em: string;
}

export interface LinhaDaPessoa extends ResumoDaLinha {
  id: string;
  token: string;
  integracao_id: number | null;
}

const contextoDoToken = (orgId: string, linhaId: string) => ({
  proposito: "voice_user_lines.token" as const,
  organizacao: orgId,
  linha: linhaId,
});

const COLUNAS =
  "id, ramal, titular, token_last4, situacao, integracao_id, verificada_em, token_encrypted, token_iv, token_tag";

function resumir(l: Record<string, unknown>): ResumoDaLinha {
  return {
    ramal: String(l.ramal),
    titular: (l.titular as string | null) ?? null,
    token_last4: String(l.token_last4),
    situacao: l.situacao === "token_invalido" ? "token_invalido" : "ativa",
    avisos_em_tempo_real: l.integracao_id != null,
    verificada_em: String(l.verificada_em),
  };
}

async function lerLinhaCrua(admin: Admin, orgId: string, userId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await admin
    .from("voice_user_lines")
    .select(COLUNAS)
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .eq("provider", "api4com")
    .maybeSingle();
  if (error) throw new Error(`linha de telefone: ${error.message}`);
  return (data as Record<string, unknown> | null) ?? null;
}

export async function resumoDaLinha(admin: Admin, orgId: string, userId: string): Promise<ResumoDaLinha | null> {
  const l = await lerLinhaCrua(admin, orgId, userId);
  return l ? resumir(l) : null;
}

/** A linha com o token aberto. `null` sem linha ou com segredo que não abre. */
export async function lerLinha(admin: Admin, orgId: string, userId: string): Promise<LinhaDaPessoa | null> {
  const l = await lerLinhaCrua(admin, orgId, userId);
  if (!l) return null;
  try {
    const token = decryptKey(
      { ciphertext: byteaToBuffer(l.token_encrypted), iv: byteaToBuffer(l.token_iv), tag: byteaToBuffer(l.token_tag) },
      contextoDoToken(orgId, String(l.id)),
    );
    return { ...resumir(l), id: String(l.id), token, integracao_id: l.integracao_id == null ? null : Number(l.integracao_id) };
  } catch {
    // Segredo que não abre (chave da instalação trocada): tratado como sem linha.
    return null;
  }
}

export type ResultadoDeConectar =
  | { ok: true; linha: ResumoDaLinha }
  | { ok: false; motivo: "token_recusado" | "sem_ramal" | "api4com" | "cifragem" | "banco" };

/**
 * `webhook` só vem quando a instalação tem endereço público em https e o
 * segredo do aviso: sem ele a ligação ainda fecha, pela rodada que lê o
 * `GET /calls` (`fecharLigacoesPelaLista`).
 */
export async function conectarLinha(p: {
  admin: Admin;
  orgId: string;
  userId: string;
  token: string;
  webhook: { url: string; gateway: string } | null;
  fetch?: Fetch;
  agora?: Date;
}): Promise<ResultadoDeConectar> {
  const token = p.token.trim();
  let titular: string | null;
  let ramal: string;
  let dominio: string | null;
  try {
    titular = (await lerTitular(token, p.fetch)).nome;
    const r = await lerRamal(token, p.fetch);
    if (!r) return { ok: false, motivo: "sem_ramal" };
    ramal = r.username;
    dominio = r.domain;
  } catch (err) {
    if (err instanceof ErroDaApi4com && err.status === 401) return { ok: false, motivo: "token_recusado" };
    return { ok: false, motivo: "api4com" };
  }

  let anterior: Record<string, unknown> | null;
  try {
    anterior = await lerLinhaCrua(p.admin, p.orgId, p.userId);
  } catch {
    return { ok: false, motivo: "banco" };
  }

  let integracaoId: number | null = null;
  if (p.webhook) {
    try {
      integracaoId = (await configurarWebhook({ token, gateway: p.webhook.gateway, url: p.webhook.url }, p.fetch)).id;
    } catch (err) {
      // Sem o aviso a ligação ainda fecha pela lista; não vale recusar a linha.
      logger.warn("[voz/linha] webhook da API4COM não cadastrado", {
        status: err instanceof ErroDaApi4com ? err.status : null,
        codigo: err instanceof ErroDaApi4com ? err.codigo : null,
      });
    }
  }

  const id = anterior ? String(anterior.id) : randomUUID();
  let cifrado;
  try {
    cifrado = encryptKey(token, contextoDoToken(p.orgId, id));
  } catch {
    return { ok: false, motivo: "cifragem" };
  }
  const agora = (p.agora ?? new Date()).toISOString();
  const linha = {
    id,
    organization_id: p.orgId,
    user_id: p.userId,
    provider: "api4com",
    token_encrypted: bufToBytea(cifrado.ciphertext),
    token_iv: bufToBytea(cifrado.iv),
    token_tag: bufToBytea(cifrado.tag),
    token_last4: cifrado.last4,
    ramal,
    dominio,
    titular,
    integracao_id: integracaoId,
    situacao: "ativa",
    verificada_em: agora,
    atualizada_em: agora,
  };
  const { error } = await p.admin.from("voice_user_lines").upsert(linha, { onConflict: "organization_id,user_id,provider" });
  if (error) return { ok: false, motivo: "banco" };

  await audit({
    action: "voice_line.connected",
    actorUserId: p.userId,
    organizationId: p.orgId,
    resourceType: "voice_user_lines",
    resourceId: id,
    metadata: { ramal, last4: cifrado.last4, avisos_em_tempo_real: integracaoId != null, trocou: anterior != null },
  });
  return { ok: true, linha: resumir(linha) };
}

/** Marca o token como recusado (a API4COM respondeu 401): a tela pede um novo. */
export async function marcarTokenInvalido(admin: Admin, orgId: string, linhaId: string): Promise<void> {
  await admin
    .from("voice_user_lines")
    .update({ situacao: "token_invalido", atualizada_em: new Date().toISOString() })
    .eq("organization_id", orgId)
    .eq("id", linhaId);
}

/** Apaga a linha. O webhook dela na API4COM sai antes, quando o token ainda vale. */
export async function desconectarLinha(p: { admin: Admin; orgId: string; userId: string; fetch?: Fetch }): Promise<boolean> {
  const linha = await lerLinha(p.admin, p.orgId, p.userId);
  if (linha?.integracao_id != null && linha.situacao === "ativa") {
    try {
      await removerIntegracao(linha.token, linha.integracao_id, p.fetch);
    } catch (err) {
      logger.warn("[voz/linha] webhook da API4COM não removido", { status: err instanceof ErroDaApi4com ? err.status : null });
    }
  }
  const { data, error } = await p.admin
    .from("voice_user_lines")
    .delete()
    .eq("organization_id", p.orgId)
    .eq("user_id", p.userId)
    .eq("provider", "api4com")
    .select("id, ramal");
  if (error) throw new Error(`linha de telefone: ${error.message}`);
  const apagada = ((data ?? []) as Array<{ id: string; ramal: string }>)[0];
  if (!apagada) return false;
  await audit({
    action: "voice_line.disconnected",
    actorUserId: p.userId,
    organizationId: p.orgId,
    resourceType: "voice_user_lines",
    resourceId: apagada.id,
    metadata: { ramal: apagada.ramal },
  });
  return true;
}

/**
 * Para onde a API4COM manda os avisos da linha. `null` quando a instalação não
 * tem endereço público em https ou não definiu `API4COM_WEBHOOK_SECRET`: aí a
 * ligação fecha pela rodada que lê a lista, um minuto depois.
 */
export function webhookDaLinha(base: string, segredo: string, gateway: string): { url: string; gateway: string } | null {
  const limpa = base.trim().replace(/\/+$/, "");
  if (!segredo || !URL.canParse(limpa)) return null;
  if (new URL(limpa).protocol !== "https:" || !urlPublicaUsavel(limpa)) return null;
  return { url: `${limpa}/api/v1/webhooks/api4com/${encodeURIComponent(segredo)}`, gateway };
}
