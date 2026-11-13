import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

import { audit } from "@/lib/audit";
import { cookieSecure } from "@/lib/supabase/cookie-secure";
import { invalidarUsuario } from "@/lib/auth/cache-curto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { InvitePayload } from "@/lib/auth/invite-token";

/**
 * O ATO de virar membro: grava o vínculo, audita e escolhe a organização ativa.
 *
 * Existe separado porque tem DOIS chamadores legítimos, e antes só havia um:
 *
 * - `app/actions/team/acceptInvite.ts` — quem já tinha conta e clicou no botão;
 * - `app/auth/confirm/route.ts` — quem acabou de confirmar o e-mail por um
 *   convite. Esse caminho conhecia o convite, tinha a sessão firmada e o e-mail
 *   provado pelo provedor de auth, e mesmo assim só redirecionava para uma tela
 *   com um botão. O vínculo é o que dá menu e organização; sem ele a pessoa
 *   entra num CRM vazio, e essa foi a experiência medida de dois convidados
 *   reais.
 *
 * A VALIDADE DO TOKEN não se decide aqui — quem decide é quem chama, e os dois
 * chamam `verifyInviteToken` antes (o segundo por dentro de
 * `decidirConviteDoSignup`, que ainda confere o e-mail contra o que o provedor
 * confirmou).
 *
 * A LINHA DE `team_invites` (migration 0238), sim, é tratada aqui — e precisa
 * ser, nos dois sentidos:
 *
 * - **Revogação.** Um convite cancelado na tela de Equipe mantém assinatura e
 *   validade boas no token; o que diz que ele morreu é a linha. Deixar essa
 *   checagem no botão de aceite (onde ela nasceu, no PR #664) daria acesso a
 *   um convite revogado a quem chegasse pelo OUTRO caminho — confirmar o
 *   e-mail —, que é justamente o caminho de quem ainda não tem conta, ou seja,
 *   o caso comum.
 * - **Fechamento.** Sem gravar `accepted_at`, o convite de quem entrou pelo
 *   e-mail fica listado como **Pendente para sempre** na aba Membros, e o
 *   administrador reenvia ou revoga um convite que já foi aceito.
 *
 * - **Existência e papel (lote 6).** A linha é obrigatória: convite sem linha
 *   não vale. O token prova só que alguém com a chave da instalação o assinou,
 *   e essa chave também autentica outras chamadas do servidor; a linha prova
 *   que um administrador abriu ESTE convite. Por isso papel, interface e quem
 *   convidou saem da linha, e não do token: reconvidar com papel menor renova a
 *   mesma linha, e o link do primeiro envio passa a dar o papel de agora. Todo
 *   emissor grava a linha (tela de Equipe, onboarding, empresa criada pela
 *   plataforma e pela agência).
 */

/** O que o aceite usa da linha de `team_invites`. */
export interface ConviteAberto {
  role: "viewer" | "agent" | "manager" | "admin";
  interface_settings: InvitePayload["interface_settings"] | null;
  invited_by: string | null;
}

/**
 * A linha do convite que este token aponta, se ela ainda vale para quem aceita.
 *
 * Vale quando existe na organização do token, não foi revogada, é do mesmo
 * e-mail do token e ainda não venceu. Já aceita, vale só para quem a aceitou:
 * é o replay do mesmo link, que segue idempotente. Qualquer outra coisa é
 * `null`, e `erro` quando a leitura falhou.
 */
export async function lerConviteAberto(
  admin: SupabaseClient,
  payload: Pick<InvitePayload, "invite_id" | "organization_id" | "email">,
  userId: string | null,
  agora: Date = new Date(),
): Promise<ConviteAberto | null | "erro"> {
  const { data: linha, error } = await admin
    .from("team_invites")
    .select("email, role, interface_settings, invited_by, expires_at, accepted_at, accepted_by, revoked_at")
    .eq("id", payload.invite_id)
    .eq("organization_id", payload.organization_id)
    .maybeSingle();
  if (error) return "erro";
  if (!linha || linha.revoked_at) return null;
  if (String(linha.email ?? "").trim().toLowerCase() !== payload.email.trim().toLowerCase()) return null;
  if (linha.accepted_at) {
    if (!userId || linha.accepted_by !== userId) return null;
  } else if (!linha.expires_at || Date.parse(linha.expires_at as string) <= agora.getTime()) {
    return null;
  }
  return {
    role: linha.role as ConviteAberto["role"],
    interface_settings: (linha.interface_settings as ConviteAberto["interface_settings"]) ?? null,
    invited_by: (linha.invited_by as string | null) ?? null,
  };
}

export type ResultadoDoConvite =
  | { ok: true; membershipId: string; mudou: boolean }
  | { ok: false; motivo: "invalid_or_expired" | "internal_error" | "limite_do_plano" };

export async function aplicarConvite(params: {
  userId: string;
  payload: InvitePayload;
  requestId?: string | null;
}): Promise<ResultadoDoConvite> {
  const { userId, payload, requestId } = params;

  const admin = createAdminClient();

  // A linha precisa existir, aberta, do mesmo e-mail e no prazo (ver o cabeçalho).
  const convite = await lerConviteAberto(admin, payload, userId);
  if (convite === "erro") return { ok: false, motivo: "internal_error" };
  if (!convite) return { ok: false, motivo: "invalid_or_expired" };

  // A organização vem do token, que aponta a linha; papel, interface e quem
  // convidou vêm da LINHA; o usuário, de quem chamou. Nada aqui vem de body.
  // #3696: o snapshot desta identidade pode ter sido gravado na tela do
  // convite, quando ela ainda não tinha vínculo. Derrubar ANTES do RPC impede
  // que uma requisição concorrente o regrave durante a escrita; o
  // `invalidarUsuario` do fim cobre o commit.
  invalidarUsuario(userId);
  const { data: resultado, error } = await admin.rpc("fn_accept_team_invite", {
    p_interface_settings: convite.interface_settings ?? { preset: "completa" },
    p_user: userId,
    p_org: payload.organization_id,
    p_role: convite.role,
    p_invited_by: convite.invited_by,
    p_issued_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : null,
    p_invited_at: new Date((payload.iat ?? payload.exp - 86400) * 1000).toISOString(),
  });

  if (error) {
    return {
      ok: false,
      // 42501 é a recusa da própria função (convite revogado ou posterior à
      // revogação) — não é falha de infraestrutura e não merece 500.
      // PT402 é o gatilho de assentos do plano (spec cobrança §5, decisão
      // D-10): a empresa está no teto de pessoas. Quem aceita precisa ler isso,
      // e não "o convite venceu" — pedir outro link falharia igual.
      motivo:
        error.code === "42501"
          ? "invalid_or_expired"
          : error.code === "PT402"
            ? "limite_do_plano"
            : "internal_error",
    };
  }

  if (resultado.changed) {
    await audit({
      action: "member.accepted",
      actorUserId: userId,
      organizationId: payload.organization_id,
      resourceType: "membership",
      resourceId: resultado.id,
      metadata: { invite_id: payload.invite_id, role: convite.role },
      requestId: requestId ?? null,
    });
  }

  // Fecha o convite na aba Membros. Idempotente: `is("accepted_at", null)` faz
  // o replay do mesmo token não mexer em nada, e `is("revoked_at", null)` impede
  // que uma corrida marque como aceito um convite cancelado no mesmo instante.
  await admin
    .from("team_invites")
    .update({ accepted_at: new Date().toISOString(), accepted_by: userId })
    .eq("id", payload.invite_id)
    .eq("organization_id", payload.organization_id)
    .is("accepted_at", null)
    .is("revoked_at", null);

  // Sem isto a pessoa entra sem organização escolhida e o app não sabe qual
  // mostrar — o mesmo motivo pelo qual o botão de aceite sempre gravou aqui.
  (await cookies()).set("active_org", payload.organization_id, {
    httpOnly: true,
    sameSite: "strict",
    secure: cookieSecure(),
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });

  // #3696: quem aceitou convite entra AGORA — o cache curto desta identidade
  // pode ter sido preenchido momentos antes (a tela de convite já carrega
  // `loadAuthUser` com o usuário ainda sem vínculo).
  invalidarUsuario(userId);

  return { ok: true, membershipId: resultado.id as string, mudou: Boolean(resultado.changed) };
}
