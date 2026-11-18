/**
 * GET /api/v1/agenda/pessoas — quem tem agenda, para a Agenda listar as pessoas.
 *
 * Exceção deliberada e MÍNIMA à matriz spec 13 §4 (team read = manager+), no
 * mesmo espírito de `/api/v1/team/assignable`: o Atendente precisa escolher de
 * quem é a agenda que ele está marcando, e sem a lista o filtro de pessoas
 * ficava invisível (issue 896, item 1). O que sai daqui é o mínimo irredutível
 * — id, papel, nome e rótulo. O rótulo usa e-mail somente se faltar nome;
 * sem campo de e-mail separado, metadata integral ou `last_sign_in_at`.
 *
 * A RLS de `user_organizations` só mostra o próprio membership a um agent, por
 * isso o client admin com filtro EXPLÍCITO de `organization_id` vindo do cookie
 * validado (`authz.org`), como manda a doutrina do repo.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { PAPEL_MINIMO_DA_LISTA } from "@/lib/agenda/lista-de-pessoas";
import { listarPessoasDaAgenda } from "@/lib/agenda/pessoas-da-agenda";

export type { PessoaDaAgenda } from "@/lib/agenda/pessoas-da-agenda";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole(PAPEL_MINIMO_DA_LISTA, {
    requestId,
    resource: "agenda",
  });
  if (!authz.ok) return authz.response;
  // `authz.org.orgId` é fonte confiável (cookie validado). A consulta mora em
  // `lib/agenda/pessoas-da-agenda.ts`, que a página da Agenda também chama.
  const lista = await listarPessoasDaAgenda(authz.org.orgId, authz.user.idioma);
  if (!lista.ok) return fail("internal_error", lista.erro, 500, { requestId });
  return ok(lista.pessoas, { requestId });
}
