/**
 * GET /api/v1/contacts/[id]/toques — a origem do cliente, toque por toque, para
 * a ficha única da interface nova (Nautilus, Bloco 5.2).
 *
 * `contact_touches` é só do servidor (RLS sem policy). A pergunta "esta pessoa
 * pode ver este contato?" é feita com a sessão de quem pede, como no
 * `negocios`: o contato que a RLS esconde é 404. Só depois a leitura dos toques
 * sai com a chave de serviço, presa à organização do contato.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { recusaDeCadastroDeMfaDaSessao } from "@/lib/auth/cadastro-de-mfa-na-sessao";
import { listarToquesDoContato } from "@/lib/leads/toques";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = randomUUID();
  const { id: contactId } = await ctx.params;

  const supabase = await createClient();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    return fail("unauthenticated", "Auth required.", 401, { requestId });
  }
  // A política de cadastro de MFA vale aqui como em `requireRole`.
  const recusaDoCadastro = await recusaDeCadastroDeMfaDaSessao(requestId);
  if (recusaDoCadastro) return recusaDoCadastro;

  const { data: contactScope, error: scopeError } = await supabase
    .from("contacts")
    .select("organization_id")
    .eq("id", contactId)
    .maybeSingle();
  if (scopeError) return fail("internal_error", scopeError.message, 500, { requestId });
  if (!contactScope) return fail("not_found", "Contato não encontrado.", 404, { requestId });

  try {
    const toques = await listarToquesDoContato(
      createAdminClient(),
      contactScope.organization_id as string,
      contactId,
    );
    return ok({ toques }, { requestId });
  } catch (erro) {
    return fail("internal_error", erro instanceof Error ? erro.message : "erro", 500, { requestId });
  }
}
