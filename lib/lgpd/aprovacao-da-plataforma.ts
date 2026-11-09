/**
 * Anonimizar a empresa inteira só começa com a aprovação do administrador da
 * instalação (decisão do dono do produto, 09/11/2026).
 *
 * O pedido nasce do webhook assinado da Nuvemshop quando a loja desinstala o
 * app, e o efeito é irreversível: todos os contatos anonimizados e a empresa
 * marcada como `redacted`. Por isso:
 *
 *   - o webhook só REGISTRA o pedido (status `received`) e o prazo de 15 dias
 *     começa a contar ali;
 *   - quem aprova é o administrador da instalação, na tela
 *     `/admin/lgpd/requests/[id]`, pela rota
 *     `app/api/v1/admin/lgpd/requests/[id]/approve/route.ts`;
 *   - a aprovação da própria empresa (`/api/v1/lgpd/requests/[id]/approve`)
 *     recusa este tipo;
 *   - o worker (`workers/lgpd-redact-worker.ts`) não executa sem a marca de
 *     aprovação E sem conferir, no banco, que quem aprovou é administrador da
 *     instalação com escopo de escrita e acesso não revogado.
 *
 * O mesmo desenho do pedido de dados (`workers/lgpd-export-worker.ts`): o
 * evento sem a marca é consumido sem efeito, e o pedido fica esperando o clique.
 */
import type { createAdminClient } from "@/lib/supabase/admin";

type ClienteAdmin = ReturnType<typeof createAdminClient>;

/** O pedido que só o administrador da instalação aprova. */
export function exigeAprovacaoDaPlataforma(pedido: {
  request_type: string;
  scope?: string | null;
}): boolean {
  return pedido.request_type === "store_redact" || pedido.scope === "tenant";
}

/** A marca que a rota de aprovação da plataforma grava no evento. */
export const ORIGEM_DA_APROVACAO_DA_PLATAFORMA = "plataforma";

/**
 * O evento traz a aprovação de um administrador da instalação que ainda pode
 * escrever? A marca no evento sozinha não basta: o banco confirma quem aprovou.
 */
export async function aprovadoPelaPlataforma(
  admin: ClienteAdmin,
  payload: Record<string, unknown> | null | undefined,
): Promise<boolean> {
  const aprovadoPor = payload?.["approved_by"];
  if (payload?.["manually_approved"] !== true) return false;
  if (payload?.["aprovacao"] !== ORIGEM_DA_APROVACAO_DA_PLATAFORMA) return false;
  if (typeof aprovadoPor !== "string" || aprovadoPor === "") return false;

  const { data, error } = await admin
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", aprovadoPor)
    .eq("scope", "full")
    .is("revoked_at", null)
    .maybeSingle();
  if (error) return false;
  return !!data;
}
