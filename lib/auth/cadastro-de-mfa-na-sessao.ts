/**
 * A pergunta da política de CADASTRO de MFA feita à sessão (o código, a
 * mensagem e a resposta estão em `lib/auth/cadastro-de-mfa.ts`, com o porquê).
 *
 * Só sessão de cookie. O Bearer `dsk_` não é sessão de pessoa e nunca passa por
 * aqui: `resolveAuthDual` só chama `requireRole` no ramo do cookie.
 *
 * Custo: quem tem fator não paga nada (`isMfaEnrolled` lê a mesma ida ao GoTrue
 * que `loadAuthUser` já fez). Quem não tem lê a política, e a resposta fica no
 * cache curto (lib/auth/cache-curto.ts) com as etiquetas da pessoa e da
 * organização: a tela de Segurança derruba a da organização ao mudar a regra, e
 * cadastrar o fator libera na hora, porque o fator nunca é lido do cache.
 *
 * Nos testes de unidade este módulo nasce substituído por "sem dívida"
 * (`tests/setup/vitest.setup.ts`), como as suítes já faziam com `mfaEmDivida`:
 * quem mede a pergunta é `tests/unit/cadastro-de-mfa-nas-rotas.test.ts`.
 */
import type { NextResponse } from "next/server";
import { cache } from "react";

import type { ApiError } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { comCacheCurto, etiquetaDeOrg, etiquetaDeUsuario } from "@/lib/auth/cache-curto";
import { recusaDeCadastroDeMfa } from "@/lib/auth/cadastro-de-mfa";
import { exigenciaDeMfa, isMfaEnrolled, loadAuthUser, orgAtivaSemPortao } from "@/lib/auth/server";
import type { ActiveOrg, AuthUser, Role } from "@/lib/auth/types";

/**
 * A política obriga ESTA pessoa a cadastrar, a carência acabou e não há fator?
 *
 * Mesmas entradas do `requiresMfa` do layout, para tela e rota responderem
 * igual. Falha ao ler os fatores LANÇA (`isMfaEnrolled`): leitura que não
 * aconteceu não vira "pode passar".
 */
export const cadastroDeMfaEmDivida = cache(
  async (
    role: Role | undefined,
    isPlatformAdmin: boolean,
    userId: string,
    orgId: string | undefined,
  ): Promise<boolean> => {
    if (await isMfaEnrolled()) return false;
    return comCacheCurto({
      chave: `cadastro-de-mfa:${userId}:${orgId ?? "-"}:${role ?? "-"}:${isPlatformAdmin ? 1 : 0}`,
      etiquetas: [etiquetaDeUsuario(userId), ...(orgId ? [etiquetaDeOrg(orgId)] : [])],
      carregar: async () => (await exigenciaDeMfa(role, isPlatformAdmin, userId, orgId)).bloqueia,
    });
  },
);

/**
 * O 403 `mfa_enrollment_required` quando a política obriga esta pessoa a
 * cadastrar o fator, a carência acabou e ela não cadastrou; `null` quando não.
 * Sem `org`, só a política da plataforma pode obrigar, como no layout.
 */
export async function recusaSeCadastroDeMfaPendente(
  user: AuthUser,
  org: Pick<ActiveOrg, "orgId" | "role"> | null,
  requestId?: string,
  role?: Role,
): Promise<NextResponse<ApiError> | null> {
  const devendo = await cadastroDeMfaEmDivida(
    role ?? org?.role,
    user.is_platform_admin,
    user.id,
    org?.orgId,
  );
  if (!devendo) return null;
  void audit({
    action: "authz.denied",
    actorUserId: user.id,
    organizationId: org?.orgId ?? null,
    requestId,
    metadata: { reason: "mfa_enrollment_required" },
  });
  return recusaDeCadastroDeMfa(user.idioma, requestId);
}

/**
 * A mesma recusa para a rota com sessão que valida o JWT por conta própria
 * (`supabase.auth.getUser()` + RLS) e não resolve organização: lê o usuário e a
 * organização ativa do cache da requisição. Sem usuário, `null`: o 401 é da rota.
 */
export async function recusaDeCadastroDeMfaDaSessao(
  requestId?: string,
): Promise<NextResponse<ApiError> | null> {
  const user = await loadAuthUser();
  if (!user) return null;
  return recusaSeCadastroDeMfaPendente(user, await orgAtivaSemPortao(user), requestId);
}
