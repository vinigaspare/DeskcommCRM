/**
 * NAUTILUS: A LISTA DE DESCADASTROS E OS EVENTOS DO RESEND.
 *
 * O webhook (`/api/v1/webhooks/resend`) entrega cada evento de e-mail. O
 * destinatário da campanha é achado pelo `email_id` (gravado no envio), e o
 * evento vira data na linha dele:
 *
 *   entregue  → `delivered_at`, status `delivered`
 *   aberto    → `read_at` (a métrica "lidas" da campanha), status `read`
 *   clicado   → `clicked_at` (e `read_at`, se ainda não tinha: quem clicou abriu)
 *   devolvido → `bounced_at`, status `failed`; devolução definitiva entra na lista
 *   spam      → `complained_at`, status `opted_out`, e entra na lista
 *   falhou / suprimido pelo Resend → status `failed`
 *
 * Status só AVANÇA: um "entregue" atrasado não desfaz um "aberto". Repetir o
 * mesmo evento não muda nada (cada data só é gravada uma vez).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { hashDoEmail, hashesPossiveisDoEmail, mascararEmail, type MotivoDeDescadastro } from "./descadastro";

export async function registrarDescadastro(
  admin: SupabaseClient,
  entrada: { organizationId: string; email: string; motivo: MotivoDeDescadastro; campaignId: string | null },
): Promise<void> {
  const { error } = await admin.from("email_descadastros").upsert(
    {
      organization_id: entrada.organizationId,
      email_hash: hashDoEmail(entrada.organizationId, entrada.email),
      email_mascarado: mascararEmail(entrada.email),
      motivo: entrada.motivo,
      campaign_id: entrada.campaignId,
    },
    { onConflict: "organization_id,email_hash", ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
}

/** Dos e-mails dados, os que estão na lista da empresa. */
export async function descadastradosEntre(
  admin: SupabaseClient,
  organizationId: string,
  emails: string[],
): Promise<Set<string>> {
  if (emails.length === 0) return new Set();
  // O hash atual e o antigo: a linha gravada antes da chave segue valendo.
  const porHash = new Map(emails.flatMap((e) => hashesPossiveisDoEmail(organizationId, e).map((h) => [h, e] as const)));
  const saida = new Set<string>();
  const hashes = [...porHash.keys()];
  for (let i = 0; i < hashes.length; i += 500) {
    const { data, error } = await admin
      .from("email_descadastros")
      .select("email_hash")
      .eq("organization_id", organizationId)
      .in("email_hash", hashes.slice(i, i + 500));
    if (error) throw new Error(error.message);
    for (const r of data ?? []) saida.add(porHash.get((r as { email_hash: string }).email_hash)!);
  }
  return saida;
}

/** A ordem do status: só se anda para a frente. */
const ORDEM: Record<string, number> = { queued: 0, sending: 1, sent: 2, delivered: 3, read: 4, replied: 5 };

export interface EventoDeEmail {
  type: string;
  created_at?: string;
  data?: {
    email_id?: string;
    bounce?: { type?: string; subType?: string; message?: string };
    failed?: { reason?: string };
  };
}

export type DesfechoDoEvento = "aplicado" | "ignorado" | "sem_destinatario";

export async function aplicarEvento(admin: SupabaseClient, evento: EventoDeEmail): Promise<DesfechoDoEvento> {
  const emailId = evento.data?.email_id;
  if (!emailId) return "ignorado";
  const { data: linha } = await admin
    .from("campaign_recipients")
    .select(
      "id, organization_id, campaign_id, recipient_address, status, delivered_at, read_at, clicked_at, bounced_at, complained_at",
    )
    .eq("email_id", emailId)
    .maybeSingle();
  const r = linha as {
    id: string;
    organization_id: string;
    campaign_id: string;
    recipient_address: string | null;
    status: string;
    delivered_at: string | null;
    read_at: string | null;
    clicked_at: string | null;
    bounced_at: string | null;
    complained_at: string | null;
  } | null;
  if (!r) return "sem_destinatario";

  const quando = evento.created_at ?? new Date().toISOString();
  const avanca = (novo: string) => (ORDEM[novo] ?? -1) > (ORDEM[r.status] ?? -1) ? { status: novo } : {};
  let mudanca: Record<string, unknown> = {};
  let descadastro: MotivoDeDescadastro | null = null;

  switch (evento.type) {
    case "email.delivered":
      if (!r.delivered_at) mudanca = { delivered_at: quando, ...avanca("delivered") };
      break;
    case "email.opened":
      if (!r.read_at) mudanca = { read_at: quando, ...avanca("read") };
      break;
    case "email.clicked":
      if (!r.clicked_at) mudanca = { clicked_at: quando, ...(r.read_at ? {} : { read_at: quando }), ...avanca("read") };
      break;
    case "email.bounced": {
      if (!r.bounced_at) {
        const definitiva = (evento.data?.bounce?.type ?? "").toLowerCase() === "permanent";
        mudanca = {
          bounced_at: quando,
          status: "failed",
          last_error_code: definitiva ? "devolvido" : "devolvido_temporario",
          last_error_detail: (evento.data?.bounce?.message ?? "").slice(0, 300) || null,
        };
        if (definitiva) descadastro = "devolucao";
      }
      break;
    }
    case "email.complained":
      if (!r.complained_at) {
        mudanca = { complained_at: quando, status: "opted_out", opted_out_at: quando };
        descadastro = "reclamacao";
      }
      break;
    case "email.failed":
    case "email.suppressed":
      if (r.status !== "failed") {
        mudanca = {
          status: "failed",
          last_error_code: evento.type === "email.failed" ? "falha_no_envio" : "suprimido_no_resend",
          last_error_detail: (evento.data?.failed?.reason ?? "").slice(0, 300) || null,
        };
      }
      break;
    default:
      return "ignorado";
  }

  if (Object.keys(mudanca).length === 0 && !descadastro) return "ignorado";
  if (Object.keys(mudanca).length > 0) {
    const { error } = await admin
      .from("campaign_recipients")
      .update(mudanca)
      .eq("organization_id", r.organization_id)
      .eq("id", r.id);
    if (error) throw new Error(error.message);
  }
  if (descadastro && r.recipient_address) {
    await registrarDescadastro(admin, {
      organizationId: r.organization_id,
      email: r.recipient_address,
      motivo: descadastro,
      campaignId: r.campaign_id,
    });
  }
  return "aplicado";
}

/**
 * O descadastro pelo link: entra na lista da empresa e, se veio de uma campanha,
 * marca o destinatário dela como `opted_out`.
 */
export async function descadastrarPeloLink(
  admin: SupabaseClient,
  carga: { organizationId: string; email: string; campaignId: string | null },
): Promise<void> {
  await registrarDescadastro(admin, { ...carga, motivo: "descadastro" });
  if (!carga.campaignId) return;
  const agora = new Date().toISOString();
  const { error } = await admin
    .from("campaign_recipients")
    .update({ status: "opted_out", opted_out_at: agora })
    .eq("organization_id", carga.organizationId)
    .eq("campaign_id", carga.campaignId)
    .eq("recipient_address", carga.email)
    .is("opted_out_at", null);
  if (error) throw new Error(error.message);
}
