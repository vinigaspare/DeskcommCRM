/**
 * NAUTILUS (6.6): monta o contexto da missão quando a ligação é atendida.
 *
 * Lido na hora do atendimento, e não no pedido: o horário pode ter sido
 * remarcado e o negócio pode ter mudado de etapa enquanto a ligação esperava
 * na fila.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { nomeDoContato } from "@/lib/contacts/rotulo-do-contato";
import { rotuloLocal } from "@/lib/tempo/agora";

import type { ContextoDaMissao, MetadadoDaLigacaoIa } from "./missao";
import { carregarContextoParaLigar } from "./pode-ligar";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export async function contextoDaMissao(
  admin: Admin,
  ligacao: { organization_id: string; lead_id: string },
  meta: MetadadoDaLigacaoIa,
  agora: Date,
): Promise<ContextoDaMissao> {
  const ctx = await carregarContextoParaLigar(admin, ligacao.organization_id, ligacao.lead_id, agora);
  let horarioMarcado: string | null = null;
  if (meta.appointment_id) {
    const { data } = await admin
      .from("calendar_appointments")
      .select("starts_at, status")
      .eq("organization_id", ligacao.organization_id)
      .eq("id", meta.appointment_id)
      .maybeSingle();
    const a = data as { starts_at?: string; status?: string } | null;
    if (a?.starts_at && (a.status === "pending" || a.status === "confirmed")) {
      horarioMarcado = rotuloLocal(new Date(a.starts_at), ctx.fuso);
    }
  }
  const nome = nomeDoContato(ctx.fatos.contato);
  return {
    motivo: meta.motivo,
    empresa: ctx.empresa,
    primeiroNome: nome && !/^\+?\d[\d\s()-]+$/.test(nome) ? (nome.split(/\s+/)[0] ?? null) : null,
    negocio: ctx.negocio?.title ?? null,
    etapa: ctx.etapa,
    horarioMarcado,
    observacao: meta.observacao,
  };
}
