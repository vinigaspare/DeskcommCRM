import { isServiceRoleConfigured } from "@/lib/audit";
import { rotulosDosResponsaveisDaAgenda } from "@/lib/agenda/rotulos-dos-responsaveis";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export interface PessoaDaAgenda {
  user_id: string;
  role: string;
  full_name: string | null;
  display_label: string;
}

/**
 * A lista MÍNIMA de quem pode aparecer na agenda: id, papel e o rótulo já resolvido.
 *
 * Mora aqui, e não na rota, porque dois lugares a pedem: `GET /api/v1/agenda/pessoas`
 * e a página da Agenda, que a entrega na PRIMEIRA pintura. Quando só a rota a
 * tinha, o filtro de pessoas chegava depois da tela e empurrava a faixa de
 * navegação no celular (40px, medido no ar).
 *
 * `organizationId` vem de fonte confiável de quem chama (cookie validado), nunca
 * do pedido. Quem chama também decide o PAPEL: esta função não autoriza ninguém.
 */
export async function listarPessoasDaAgenda(
  organizationId: string,
  idioma: Parameters<typeof traduzir>[1],
): Promise<{ ok: true; pessoas: PessoaDaAgenda[] } | { ok: false; erro: string }> {
  const client = isServiceRoleConfigured() ? createAdminClient() : await createClient();
  const { data: rows, error } = await client
    .from("user_organizations")
    .select("user_id, role")
    .eq("organization_id", organizationId)
    .is("revoked_at", null)
    .order("created_at", { ascending: true });
  if (error) return { ok: false, erro: error.message };

  const membros = (rows ?? []) as Array<{ user_id: string; role: string }>;
  const identidades = await rotulosDosResponsaveisDaAgenda(
    membros.map((m) => m.user_id),
    (texto) => traduzir(texto, idioma),
  );
  return {
    ok: true,
    pessoas: membros.map((m) => ({
      ...m,
      full_name: identidades.get(m.user_id)!.full_name,
      display_label: identidades.get(m.user_id)!.display_label,
    })),
  };
}
