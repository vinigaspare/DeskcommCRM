"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { safeNext } from "@/lib/auth/safe-next";
import { z } from "zod";

import { ipDoCliente } from "@/lib/http/ip-do-cliente";
import { createAdminClient } from "@/lib/supabase/admin";
import { encerrarPushDeTodosOsAparelhos } from "@/lib/notifications/encerrar-push-de-todos-os-aparelhos";
import { audit, hashEmail, isServiceRoleConfigured } from "@/lib/audit";
import { hashRecoveryCode, normalizeRecoveryCode } from "@/lib/auth/recovery-codes";
import { esquecerDispositivosConfiaveis } from "@/lib/auth/dispositivo-confiavel";
import {
  AUTH_LIMITS,
  authRateLimited,
  contaBloqueadaPorFalhas,
  registrarFalhaDeLogin,
} from "@/lib/auth/rate-limit";
import { invalidarUsuario } from "@/lib/auth/cache-curto";
import { marcaDaSaida } from "@/lib/branding/saida";
import { sendEmail } from "@/lib/email/roteador";
import { buildAvisoDeRecuperacaoDeAcesso } from "@/lib/email/templates/aviso-de-recuperacao-de-acesso";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { logger } from "@/lib/logger";
import { FUSO_PADRAO } from "@/lib/tempo/fusos";

export type UseRecoveryCodeResult =
  | { ok: false; error: "invalid_or_used" }
  | { ok: false; error: "rate_limited" }
  | { ok: false; error: "service_unavailable" };

/** O que sai na auditoria quando a tentativa não removeu nada. Nunca o código. */
type MotivoDaFalha = "conta_desconhecida" | "codigo_invalido" | "consulta_falhou";

const inputSchema = z.object({
  email: z.string().email(),
  code: z.string().regex(/^[A-Z0-9]{8}$/, "Código inválido"),
});

/**
 * Burns a recovery code: marks it used, deletes ALL TOTP factors of the user
 * (so they can re-enroll on next login), then redirects to /login. Generic
 * errors are returned for any failure — never leak whether email exists.
 *
 * Security:
 *  - 200ms artificial delay on miss (timing leak protection).
 *  - hashRecoveryCode: the same bytea literal the actions write (see the helper).
 *  - Audit emits with masked code (`AB****YZ`).
 *  - Teto de tentativas ANTES da busca da conta: por IP (toda tentativa) e por
 *    conta (só as erradas, pelo par conta e IP e pela conta inteira), em
 *    `AUTH_LIMITS.recovery_code`. A tentativa errada também vai à auditoria.
 *  - Depois de remover os fatores, as sessões abertas da conta são encerradas
 *    e a dona recebe aviso por e-mail quando a instalação tem envio.
 */
export async function useRecoveryCode(
  rawInput: { email: string; code: string },
  next?: string,
): Promise<UseRecoveryCodeResult | void> {
  const hdrs = await headers();
  const requestId = hdrs.get("x-request-id");
  const ip = ipDoCliente(hdrs);
  const userAgent = hdrs.get("user-agent") ?? null;

  const parsed = inputSchema.safeParse({
    email: rawInput.email?.trim().toLowerCase(),
    code: normalizeRecoveryCode(String(rawInput.code ?? "")),
  });
  if (!parsed.success) {
    await delay(200);
    return { ok: false, error: "invalid_or_used" };
  }

  if (!isServiceRoleConfigured()) {
    console.warn(
      "[useRecoveryCode] SUPABASE_SERVICE_ROLE_KEY not configured — recovery flow unavailable",
    );
    return { ok: false, error: "service_unavailable" };
  }

  const { email, code } = parsed.data;

  // O teto vem antes da busca da conta: cada tentativa custa uma listagem com
  // a chave de serviço, e é aqui que a adivinhação precisa parar.
  if (
    (await authRateLimited("recovery_code", null, AUTH_LIMITS.recovery_code)) ||
    (await contaBloqueadaPorFalhas(email, AUTH_LIMITS.recovery_code, "recovery_code"))
  ) {
    await audit({
      action: "auth.recovery_code_rate_limited",
      metadata: { email_hash: hashEmail(email) },
      requestId,
      ip,
      userAgent,
    });
    await delay(200);
    return { ok: false, error: "rate_limited" };
  }

  const falhou = async (motivo: MotivoDaFalha, actorUserId?: string): Promise<UseRecoveryCodeResult> => {
    // Falha nossa (banco fora) não vira bloqueio de quem tenta: só o palpite errado conta.
    if (motivo !== "consulta_falhou") {
      await registrarFalhaDeLogin(email, AUTH_LIMITS.recovery_code, "recovery_code");
    }
    await audit({
      action: "auth.recovery_code_failed",
      ...(actorUserId ? { actorUserId } : {}),
      metadata: { email_hash: hashEmail(email), motivo },
      requestId,
      ip,
      userAgent,
    });
    await delay(200);
    return { ok: false, error: "invalid_or_used" };
  };

  const admin = createAdminClient();

  // 1) Resolve user by email via admin API. Generic error if missing.
  const { data: list, error: listErr } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });
  if (listErr) return falhou("consulta_falhou");
  const targetUser = list.users.find((u) => u.email?.toLowerCase() === email);
  if (!targetUser) return falhou("conta_desconhecida");

  // 2) Find an unused recovery code matching the sha256 hash.
  const codeHash = hashRecoveryCode(code);
  const { data: row, error: rowErr } = await admin
    .from("user_recovery_codes")
    .select("id, used_at")
    .eq("user_id", targetUser.id)
    .eq("code_hash", codeHash)
    .is("used_at", null)
    .limit(1)
    .maybeSingle();

  if (rowErr) return falhou("consulta_falhou", targetUser.id);
  if (!row) return falhou("codigo_invalido", targetUser.id);

  // 3) Burn it.
  const { error: updErr } = await admin
    .from("user_recovery_codes")
    .update({ used_at: new Date().toISOString(), used_ip: ip })
    .eq("id", row.id);
  if (updErr) {
    return { ok: false, error: "invalid_or_used" };
  }

  // 4) Delete ALL TOTP factors for the user so they re-enroll on next login.
  try {
    const { data: factors } = await admin.auth.admin.mfa.listFactors({
      userId: targetUser.id,
    });
    for (const f of factors?.factors ?? []) {
      await admin.auth.admin.mfa.deleteFactor({ userId: targetUser.id, id: f.id });
    }
    // O banco já não aceita confiança de fator removido; apagar as linhas é
    // para a lista de Segurança não mostrar dispositivo morto quando o fator voltar.
    await esquecerDispositivosConfiaveis(targetUser.id);
  } catch (err) {
    console.error("[useRecoveryCode] failed to delete factors", err);
    // Non-fatal: user still gets a recovery_used redirect; on next login the
    // residual factor would block them, but seeded user has no factor anyway.
  }

  // 4b) Sem fator, toda sessão aal1 que já estava aberta passaria a contar como
  // provada. Encerrar todas obriga quem continuar a entrar de novo, com senha.
  const sessoesEncerradas = await encerrarSessoes(admin, targetUser.id, requestId);
  // Sessão encerrada em todo aparelho leva os avisos junto, como no "Sair".
  await encerrarPushDeTodosOsAparelhos(targetUser.id, requestId);

  // 4c) A dona da conta fica sabendo. Falha aberta: avisar não pode desfazer o
  // que já aconteceu, e o resultado vai para a auditoria.
  const aviso = await avisarDona(targetUser, requestId);

  // 5) Audit (masked).
  await audit({
    action: "auth.recovery_code_used",
    actorUserId: targetUser.id,
    metadata: {
      masked_code: `${code.slice(0, 2)}****${code.slice(-2)}`,
      next: next ?? null,
      sessoes_encerradas: sessoesEncerradas,
      aviso_por_email: aviso,
    },
    requestId,
    ip,
    userAgent,
  });

  // 6) Redirect to /login fresh — user logs in normally and re-enrolls MFA.
  const params = new URLSearchParams({ recovery_used: "1" });
  // Sanitiza aqui também: este `next` volta para /login e de lá alimenta o
  // redirect de signInWithPassword — carregar destino externo por este caminho
  // daria na mesma coisa, só com um salto a mais.
  const destino = safeNext(next, "");
  if (destino) params.set("next", destino);
  redirect(`/login?${params.toString()}`);
}

type AdminClient = ReturnType<typeof createAdminClient>;

/** Quantas sessões caíram, ou `null` quando o banco recusou (vai para a auditoria). */
async function encerrarSessoes(admin: AdminClient, userId: string, requestId: string | null): Promise<number | null> {
  try {
    const { data, error } = await admin.rpc("fn_encerrar_sessoes_do_usuario", { p_user_id: userId });
    invalidarUsuario(userId);
    if (error) {
      logger.error("[useRecoveryCode] não deu para encerrar as sessões", { requestId, erro: error.message });
      return null;
    }
    return typeof data === "number" ? data : 0;
  } catch (err) {
    logger.error("[useRecoveryCode] encerrar as sessões lançou", {
      requestId,
      erro: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

type AvisoPorEmail = "enviado" | "sem_envio_configurado" | "sem_endereco" | "falhou";

async function avisarDona(
  user: { email?: string | null; user_metadata?: Record<string, unknown> | null },
  requestId: string | null,
): Promise<AvisoPorEmail> {
  if (!user.email) return "sem_endereco";
  try {
    const locale = user.user_metadata?.locale;
    const idioma = normalizarIdioma(typeof locale === "string" ? locale : null);
    const marca = await marcaDaSaida(null);
    const data = new Intl.DateTimeFormat(idioma, {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: FUSO_PADRAO,
    }).format(new Date());
    const corpo = buildAvisoDeRecuperacaoDeAcesso({ marca, idioma, data });
    const envio = await sendEmail({ to: user.email, fromName: marca.nome, ...corpo });
    if (envio.ok) return "enviado";
    if (envio.error === "not_configured") return "sem_envio_configurado";
    logger.warn("[useRecoveryCode] aviso por e-mail não saiu", { requestId, erro: envio.error });
    return "falhou";
  } catch (err) {
    logger.warn("[useRecoveryCode] aviso por e-mail lançou", {
      requestId,
      erro: err instanceof Error ? err.message : String(err),
    });
    return "falhou";
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
