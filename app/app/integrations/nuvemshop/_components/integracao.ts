/**
 * A integração da loja, lida no servidor.
 *
 * Duas páginas precisam dela: a da própria loja, que desenha o detalhe, e a de
 * Conexões, que mostra a linha da loja no grupo E-commerce com o estado certo.
 * É a mesma leitura de sempre (uma linha de `tenant_integrations` da empresa
 * ativa); só mudou de arquivo para as duas páginas dividirem.
 */
import type { EstadoDaLinha } from "@/components/connections/canais-da-lista";
import { createAdminClient } from "@/lib/supabase/admin";

export interface IntegrationRow {
  id: string;
  status: string;
  scopes: string[];
  store_metadata: { store_id?: string } | null;
  webhook_subscriptions: Record<string, { id: number | null; error?: string }> | null;
  last_sync_at: string | null;
}

/**
 * O cliente é o de serviço, que ignora a RLS: o filtro por empresa é feito à
 * mão, com o id que veio da sessão de quem está logado.
 */
export async function loadIntegration(orgId: string): Promise<IntegrationRow | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("tenant_integrations")
    .select("id, status, scopes, store_metadata, webhook_subscriptions, last_sync_at")
    .eq("organization_id", orgId)
    .eq("provider", "nuvemshop")
    .maybeSingle();
  return (data as IntegrationRow | null) ?? null;
}

/** A loja está ligada a esta empresa? Desconectada conta como não ligada. */
export function lojaConectada(integracao: IntegrationRow | null): integracao is IntegrationRow {
  return integracao !== null && integracao.status !== "disconnected";
}

/** O estado da linha da loja na lista de canais. */
export function estadoDaLoja(integracao: IntegrationRow | null): EstadoDaLinha {
  if (!lojaConectada(integracao)) return "desligado";
  return integracao.status === "healthy" ? "conectado" : "atencao";
}
