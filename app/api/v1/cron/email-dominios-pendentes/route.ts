/**
 * O DOMÍNIO DE E-MAIL QUE NÃO VERIFICOU SOLTA O NOME (Nautilus).
 *
 * Um domínio de envio só prova que é da empresa quando o DNS confere. Até lá ele
 * é uma reserva, e a reserva sem prazo seguraria o nome para a instalação inteira
 * (o índice de `email_dominios.dominio` é único) e ocuparia a conta Resend, que é
 * uma só. Esta rodada tira da conta e da tabela o domínio que não verificou em
 * `DIAS_PARA_VERIFICAR` dias. A regra é de `lib/email-marketing/dominios.ts`; aqui
 * só a cadência e a trilha.
 *
 * O que ela NÃO toca: domínio verificado, e domínio que uma campanha usa (a
 * campanha aponta para ele; fica para quem a apagar). Não fala com ninguém de
 * fora além da conta Resend da plataforma, e só para remover.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { expirarDominiosPendentes } from "@/lib/email-marketing/dominios";
import { ResendNaoConfigurado } from "@/lib/email-marketing/resend";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }

  let r: Awaited<ReturnType<typeof expirarDominiosPendentes>>;
  try {
    r = await expirarDominiosPendentes(createAdminClient());
  } catch (erro) {
    // Sem a chave do Resend não há domínio para soltar na conta: a rodada não
    // faz nada, e isso não é falha.
    if (erro instanceof ResendNaoConfigurado) {
      return ok({ examinados: 0, expirados: 0, mantidos: 0, resend: "nao_configurado" }, { requestId });
    }
    logger.error("[email-dominios-pendentes] varredura falhou", {
      error: erro instanceof Error ? erro.message : String(erro),
      requestId,
    });
    return fail("internal_error", "Falha ao expirar domínios pendentes.", 500, { requestId });
  }

  // Uma linha por domínio solto, na trilha da empresa dona: a rodada que não
  // soltou nada não audita (CLAUDE.md, Audit log).
  for (const d of r.expirados) {
    if (d.organizationId) {
      await audit({
        action: "email.dominio_expirado",
        organizationId: d.organizationId,
        resourceType: "email_dominio",
        resourceId: d.id,
        requestId,
        metadata: { dominio: d.dominio },
      });
    }
  }

  return ok({ examinados: r.examinados, expirados: r.expirados.length, mantidos: r.mantidos }, { requestId });
}

export const GET = handle;
export const POST = handle;
