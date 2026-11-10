/**
 * A loja da Nuvemshop e a empresa dona dela.
 *
 * O id da loja (`store_metadata.store_id`) decide para qual empresa vão os
 * pedidos, os eventos e os pedidos de LGPD da loja. O banco garante uma empresa
 * por loja (índice único da migration 9956) e só o servidor grava o id. A busca
 * não depende de linha única: lê até duas e só devolve a empresa quando há uma
 * só. Mais de uma é estado que o banco não deixa nascer; se aparecer, ninguém
 * recebe, e o log diz qual loja.
 */
import { logger } from "@/lib/logger";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

export interface IntegracaoDaLoja {
  id: string;
  organization_id: string;
  webhook_secret_encrypted: string;
}

export type BuscaDaLoja =
  | { ok: true; integracao: IntegracaoDaLoja }
  | { ok: false; motivo: "nao_encontrada" | "repetida" | "erro_de_leitura" };

export async function integracaoDaLoja(admin: Admin, storeId: string): Promise<BuscaDaLoja> {
  const { data, error } = await admin
    .from("tenant_integrations")
    .select("id, organization_id, webhook_secret_encrypted")
    .eq("provider", "nuvemshop")
    .eq("store_metadata->>store_id", storeId)
    .limit(2);
  if (error) return { ok: false, motivo: "erro_de_leitura" };
  const linhas = (data ?? []) as IntegracaoDaLoja[];
  if (linhas.length === 0) return { ok: false, motivo: "nao_encontrada" };
  if (linhas.length > 1) {
    logger.error("[nuvemshop] a mesma loja está em mais de uma empresa; o evento não é entregue", {
      store_id: storeId,
    });
    return { ok: false, motivo: "repetida" };
  }
  return { ok: true, integracao: linhas[0]! };
}

/**
 * Outra empresa já tem esta loja? Lido antes de gravar a conexão: ligada lá,
 * a conexão daqui é recusada; desligada lá, a loja é liberada (o id sai daquela
 * linha para `store_id_anterior`, sem apagar nada) e a conexão daqui segue,
 * porque quem autorizou na Nuvemshop é a dona da loja.
 */
export async function lojaEmOutraEmpresa(
  admin: Admin,
  storeId: string,
  organizationId: string,
): Promise<"livre" | "ligada_em_outra" | "erro_de_leitura"> {
  const { data, error } = await admin
    .from("tenant_integrations")
    .select("id, organization_id, status, store_metadata")
    .eq("provider", "nuvemshop")
    .eq("store_metadata->>store_id", storeId)
    .neq("organization_id", organizationId)
    .limit(5);
  if (error) return "erro_de_leitura";
  const outras = (data ?? []) as Array<{ id: string; organization_id: string; status: string; store_metadata: Record<string, unknown> | null }>;
  if (outras.some((o) => o.status !== "disconnected")) return "ligada_em_outra";
  for (const o of outras) {
    const resto: Record<string, unknown> = { ...(o.store_metadata ?? {}) };
    delete resto.store_id;
    const { error: erroAoLiberar } = await admin
      .from("tenant_integrations")
      .update({ store_metadata: { ...resto, store_id_anterior: storeId } })
      .eq("id", o.id)
      .eq("organization_id", o.organization_id);
    if (erroAoLiberar) return "erro_de_leitura";
  }
  return "livre";
}
