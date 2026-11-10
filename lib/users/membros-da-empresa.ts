/**
 * Quais destes ids são de pessoas da empresa — antes de perguntar nome ou
 * e-mail ao Auth com o service role.
 *
 * Os ids que os relatórios resolvem vêm de colunas de dados da empresa (o autor
 * da atividade, o dono da ligação). A consulta ao Auth (`getUserById`) não sabe
 * de empresa nenhuma: responde por qualquer conta da instalação. Por isso o
 * nome só é procurado para quem tem ou teve vínculo com a empresa; o resto
 * fica sem nome e a tela mostra o rótulo genérico.
 *
 * Vínculo encerrado conta: quem saiu da equipe continua sendo o autor do que
 * fez ali, e o relatório segue dizendo o nome.
 */
import { logger } from "@/lib/logger";
import type { createAdminClient } from "@/lib/supabase/admin";

export async function idsDaEmpresa(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  ids: ReadonlyArray<string>,
): Promise<Set<string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  if (unicos.length === 0) return new Set();
  const { data, error } = await admin
    .from("user_organizations")
    .select("user_id")
    .eq("organization_id", organizationId)
    .in("user_id", unicos);
  if (error) {
    logger.warn("[membros-da-empresa] leitura dos vínculos falhou; nenhum nome é resolvido", {
      organization_id: organizationId,
      erro: error.message,
    });
    return new Set();
  }
  return new Set(((data ?? []) as Array<{ user_id: string }>).map((l) => l.user_id));
}
