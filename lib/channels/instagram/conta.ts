/**
 * NAUTILUS: A CONTA DO INSTAGRAM CONECTADA — a linha de `channel_sessions` com o
 * token já decifrado. Só servidor: o token nunca sai daqui para a tela.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

import { CHANNEL_PROVIDER_INSTAGRAM } from "../capabilities";

export interface MetadataDoInstagram {
  usuario?: string;
  nome?: string | null;
  foto?: string | null;
  /** O id que o login devolveu (pode ser o id do app, diferente do da conta). */
  idDoLogin?: string | null;
  conectadoEm?: string;
  assinados?: string[];
  erro?: string | null;
  /**
   * O token é de OUTRO sistema (o app do Motor de DM, no teste de 30/10/2026),
   * que renova e cuida da assinatura. O Nautilus só usa: não renova (duas
   * renovações derrubam a sessão da conta) e não desassina ao desconectar.
   */
  tokenCompartilhado?: boolean;
}

export interface ContaConectada {
  id: string;
  organizationId: string;
  contaId: string;
  token: string;
  metadata: Record<string, unknown>;
  instagram: MetadataDoInstagram;
}

export const COLUNAS_DA_CONTA =
  "id, organization_id, instagram_account_id, instagram_token_encrypted, instagram_token_expira_em, instagram_token_renovado_em, metadata, status, display_name";

export function lerMetadataDoInstagram(metadata: unknown): MetadataDoInstagram {
  const m = (metadata as { instagram?: MetadataDoInstagram } | null)?.instagram;
  return m && typeof m === "object" ? m : {};
}

async function montar(admin: SupabaseClient, linha: unknown): Promise<ContaConectada | null> {
  const s = linha as {
    id: string;
    organization_id: string;
    instagram_account_id: string | null;
    instagram_token_encrypted: string | null;
    metadata: Record<string, unknown> | null;
  } | null;
  if (!s?.instagram_account_id || !s.instagram_token_encrypted) return null;
  const token = await decryptWebhookSecret(admin, s.instagram_token_encrypted);
  if (!token) return null;
  return {
    id: s.id,
    organizationId: s.organization_id,
    contaId: s.instagram_account_id,
    token,
    metadata: s.metadata ?? {},
    instagram: lerMetadataDoInstagram(s.metadata),
  };
}

/**
 * A conta pelo id que chega no webhook (`entry.id`). É a ÚNICA busca sem
 * empresa no filtro, e é de propósito: o webhook do login do Instagram é um só
 * para o app inteiro (não há URL por sessão, como no canal oficial), e o evento
 * da Meta não diz a empresa. O índice único `channel_sessions_instagram_conta_ativa`
 * garante uma empresa por conta; mesmo assim a busca falha FECHADA: duas linhas
 * (ou erro) = nenhuma conta, e o evento é descartado em vez de cair na empresa
 * errada.
 */
export async function contaPeloIdDoInstagram(admin: SupabaseClient, contaId: string): Promise<ContaConectada | null> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select(COLUNAS_DA_CONTA)
    .eq("provider", CHANNEL_PROVIDER_INSTAGRAM)
    .eq("instagram_account_id", contaId)
    .is("archived_at", null)
    .limit(2);
  if (error || !data || data.length !== 1) return null;
  return montar(admin, data[0]);
}

export async function contaDaEmpresa(
  admin: SupabaseClient,
  organizationId: string,
  contaId?: string,
): Promise<ContaConectada | null> {
  let q = admin
    .from("channel_sessions")
    .select(COLUNAS_DA_CONTA)
    .eq("organization_id", organizationId)
    .eq("provider", CHANNEL_PROVIDER_INSTAGRAM)
    .is("archived_at", null);
  if (contaId) q = q.eq("instagram_account_id", contaId);
  const { data } = await q.limit(1).maybeSingle();
  return montar(admin, data);
}

/** A conta pela sessão do canal (as automações carregam `channel_session_id` no evento). */
export async function contaPelaSessao(
  admin: SupabaseClient,
  organizationId: string,
  sessionId: string,
): Promise<ContaConectada | null> {
  const { data } = await admin
    .from("channel_sessions")
    .select(COLUNAS_DA_CONTA)
    .eq("organization_id", organizationId)
    .eq("provider", CHANNEL_PROVIDER_INSTAGRAM)
    .eq("id", sessionId)
    .is("archived_at", null)
    .maybeSingle();
  return montar(admin, data);
}
