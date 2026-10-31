/**
 * NAUTILUS: A RENOVAÇÃO DO TOKEN DO INSTAGRAM — mais 60 dias, sem derrubar a conta.
 *
 * 🚨 Lição do Motor de DM (24/09/2026): duas renovações do mesmo token em menos
 * de um minuto, de servidores diferentes, fizeram a Meta invalidar a sessão
 * inteira da conta, com todos os tokens do app juntos. Por isso:
 * - só renova token com 7 dias ou mais desde a última renovação (ou conexão);
 * - a linha é RESERVADA antes de chamar a Meta, por um UPDATE condicional em
 *   `instagram_token_renovado_em`: duas rodadas ao mesmo tempo (o servidor e
 *   um CRM local no mesmo banco) não renovam as duas.
 * O token novo é conferido em `/me` antes de ser gravado: token quebrado
 * gravado derruba todo envio.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

import { CHANNEL_PROVIDER_INSTAGRAM } from "../capabilities";
import { ErroDoInstagram, lerConta, renovarToken } from "./api";
import { contaDaEmpresa, lerMetadataDoInstagram } from "./conta";

export const DIAS_ENTRE_RENOVACOES = 7;

export interface ResultadoDaRenovacao {
  contas: number;
  renovadas: number;
  falhas: number;
}

export async function rodarRenovacaoDoInstagram(admin: SupabaseClient, agora = new Date()): Promise<ResultadoDaRenovacao> {
  const r: ResultadoDaRenovacao = { contas: 0, renovadas: 0, falhas: 0 };
  const limite = new Date(agora.getTime() - DIAS_ENTRE_RENOVACOES * 86_400_000).toISOString();
  const { data } = await admin
    .from("channel_sessions")
    .select("id, organization_id, instagram_account_id, metadata")
    .eq("provider", CHANNEL_PROVIDER_INSTAGRAM)
    .is("archived_at", null)
    .not("instagram_token_encrypted", "is", null)
    .or(`instagram_token_renovado_em.is.null,instagram_token_renovado_em.lt.${limite}`)
    .limit(20);
  // Token de outro sistema (`tokenCompartilhado`) quem renova é o dono dele.
  const linhas = ((data ?? []) as { id: string; organization_id: string; instagram_account_id: string; metadata: unknown }[]).filter(
    (l) => !lerMetadataDoInstagram(l.metadata).tokenCompartilhado,
  );
  r.contas = linhas.length;

  for (const linha of linhas) {
    // A reserva: só uma rodada passa daqui para cada linha.
    const { data: reservada } = await admin
      .from("channel_sessions")
      .update({ instagram_token_renovado_em: agora.toISOString() })
      .eq("organization_id", linha.organization_id)
      .eq("id", linha.id)
      .or(`instagram_token_renovado_em.is.null,instagram_token_renovado_em.lt.${limite}`)
      .select("id");
    if ((reservada ?? []).length === 0) continue;

    const conta = await contaDaEmpresa(admin, linha.organization_id, linha.instagram_account_id);
    if (!conta) continue;
    try {
      const novo = await renovarToken(conta.token);
      await lerConta(novo.token);
      const cifrado = await encryptWebhookSecret(admin, novo.token);
      if (!cifrado) throw new Error("cifra indisponível");
      await admin
        .from("channel_sessions")
        .update({
          instagram_token_encrypted: cifrado,
          instagram_token_expira_em: novo.expiraEm.toISOString(),
          status: "WORKING",
          status_reason: null,
          metadata: { ...conta.metadata, instagram: { ...conta.instagram, erro: null } },
        })
        .eq("organization_id", conta.organizationId)
        .eq("id", conta.id);
      r.renovadas++;
    } catch (err) {
      r.falhas++;
      const morto = err instanceof ErroDoInstagram && err.tokenMorto;
      await admin
        .from("channel_sessions")
        .update({
          ...(morto ? { status: "FAILED", status_reason: "instagram_token_invalido" } : {}),
          metadata: {
            ...conta.metadata,
            instagram: { ...conta.instagram, erro: err instanceof Error ? err.message.slice(0, 300) : "falha" },
          },
        })
        .eq("organization_id", conta.organizationId)
        .eq("id", conta.id);
    }
  }
  return r;
}
