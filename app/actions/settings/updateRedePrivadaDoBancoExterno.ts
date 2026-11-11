"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { escritaDeAdminOuRecusa } from "@/lib/auth/escritaDeAdminOuRecusa";
import {
  gravarRedePrivadaDoBancoExterno,
  redePrivadaLiberadaParaBancoExterno,
} from "@/lib/external-db/rede-privada";
import { ipDoCliente } from "@/lib/http/ip-do-cliente";
import { createAdminClient } from "@/lib/supabase/admin";

export type UpdateRedePrivadaResult = { ok: true } | { ok: false; error: string };

const entradaSchema = z.object({ ligado: z.boolean() });

/**
 * Libera (ou bloqueia de novo) a rede privada do servidor como destino do banco
 * externo. Quem decide é quem administra a INSTALAÇÃO, pelo mesmo motivo do
 * interruptor do módulo (`updateModuloDaInstalacao.ts`): a rede é de quem paga
 * a máquina, e o admin de uma empresa hospedada não responde por ela.
 *
 * Auditado porque "desde quando uma empresa podia apontar o banco para a rede
 * do servidor?" não tem resposta em nenhuma outra tabela.
 */
export async function updateRedePrivadaDoBancoExterno(
  input: z.infer<typeof entradaSchema>,
): Promise<UpdateRedePrivadaResult> {
  const escrita = await escritaDeAdminOuRecusa();
  if (!escrita.ok) return escrita;
  const { user } = escrita.ctx;

  const parsed = entradaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const { ligado } = parsed.data;

  const db = createAdminClient();
  const antes = await redePrivadaLiberadaParaBancoExterno(db);
  if (!(await gravarRedePrivadaDoBancoExterno(db, ligado, user.id))) {
    return { ok: false, error: "write_failed" };
  }

  const hdrs = await headers();
  await audit({
    action: "platform.banco_externo_rede_privada_updated",
    actorUserId: user.id,
    resourceType: "platform_config",
    requestId: hdrs.get("x-request-id"),
    ip: ipDoCliente(hdrs),
    userAgent: hdrs.get("user-agent"),
    metadata: { de: antes, para: ligado },
  });
  revalidatePath("/admin/sistema");
  return { ok: true };
}
