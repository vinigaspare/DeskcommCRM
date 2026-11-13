/**
 * NAUTILUS: a empresa criada pelo painel do dono nasce na interface nova.
 *
 * O painel cria pela `fn_create_tenant_with_owner`, que monta `settings` dentro
 * do SQL. Em vez de mexer na função (cinco corpos no baseline), a rota liga a
 * chave logo depois, relendo `settings` para não apagar o que a função gravou.
 * Falhar aqui não desfaz a empresa: ela fica na interface de hoje e o
 * `scripts/nautilus/virada.mjs` liga depois.
 */
import { logger } from "@/lib/logger";
import { gravarSettingsDaOrganizacao } from "@/lib/organizacoes/settings";
import type { createAdminClient } from "@/lib/supabase/admin";

import { comInterfaceNova } from "./interface-nova";

export async function ligarInterfaceNovaNaEmpresaCriada(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
): Promise<boolean> {
  // Nada aqui pode derrubar a criação: a empresa já existe quando isto roda.
  try {
    const { data, error } = await admin
      .from("organizations")
      .select("settings")
      .eq("id", organizationId)
      .maybeSingle();
    if (error || !data) {
      logger.warn("interface_nova: leitura da empresa nova falhou", {
        organizationId,
        err: error?.message,
      });
      return false;
    }
    const atual = (data as { settings?: unknown }).settings;
    const settings =
      atual && typeof atual === "object" && !Array.isArray(atual)
        ? (atual as Record<string, unknown>)
        : {};
    const { error: erro } = await gravarSettingsDaOrganizacao(
      admin,
      organizationId,
      settings,
      comInterfaceNova(settings),
    );
    if (erro) {
      logger.warn("interface_nova: gravação na empresa nova falhou", {
        organizationId,
        err: erro.message,
      });
      return false;
    }
    return true;
  } catch (erro) {
    logger.warn("interface_nova: a empresa nova ficou sem a chave", {
      organizationId,
      err: erro instanceof Error ? erro.message : String(erro),
    });
    return false;
  }
}
