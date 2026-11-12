/**
 * GET  /api/v1/leads/[id]/ligacao-ia — a IA pode ligar para este negócio? (Nautilus 6.6)
 * POST /api/v1/leads/[id]/ligacao-ia — pede a ligação (agent+).
 *
 * O GET alimenta o botão "IA liga" da ficha: some quando a empresa não tem
 * agente de voz ou tronco (`disponivel: false`), mostra a frase da recusa
 * quando a regra diz não, e mostra a ligação na fila ou a última feita.
 *
 * O POST não disca: põe na fila (`lib/voice/ligacao-ia/pedir.ts`), e o agente
 * de voz liga no horário da empresa. 201 quando entrou agora, 200 quando já
 * estava na fila.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { lerMetadadoDaLigacaoIa, MOTIVOS_DA_LIGACAO } from "@/lib/voice/ligacao-ia/missao";
import { pedirLigacaoDaIa } from "@/lib/voice/ligacao-ia/pedir";
import {
  carregarContextoParaLigar,
  decidirSePodeLigar,
  MENSAGEM_DE_NAO_LIGAR,
} from "@/lib/voice/ligacao-ia/pode-ligar";

export const dynamic = "force-dynamic";

const pedidoSchema = z.object({
  motivo: z.enum(MOTIVOS_DA_LIGACAO),
  appointment_id: z.string().uuid().optional(),
  observacao: z.string().trim().max(500).optional(),
});

/**
 * O resumo da ligação fica na ficha do negócio, e o que é lido abaixo sai com a
 * chave de serviço, que ignora a RLS. Quem responde se a pessoa enxerga o negócio é
 * a policy de `crm_leads`, pela sessão.
 */
async function negocioVisivelNaSessao(organizationId: string, leadId: string): Promise<boolean> {
  const sessao = await createClient();
  const { data, error } = await sessao
    .from("crm_leads")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("id", leadId)
    .maybeSingle();
  return !error && data !== null;
}

/**
 * O próximo horário marcado (pendente ou confirmado, ainda por vir) do contato
 * do negócio. A tela só oferece "Confirmar o horário marcado" quando ele existe,
 * e o pedido sem horário escolhido confirma este.
 */
async function proximoHorarioMarcado(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  contatoId: string | null,
): Promise<string | null> {
  if (!contatoId) return null;
  const { data } = await admin
    .from("calendar_appointments")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("contact_id", contatoId)
    .in("status", ["pending", "confirmed"])
    .gt("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "voice_calls" });
  if (!authz.ok) return authz.response;
  const { id: leadId } = await ctx.params;
  if (!z.string().uuid().safeParse(leadId).success) return fail("validation_failed", "Negócio inválido.", 422, { requestId });

  const orgId = authz.org.orgId;
  if (!(await negocioVisivelNaSessao(orgId, leadId))) {
    return fail("not_found", traduzir("Negócio não encontrado.", authz.user.idioma), 404, { requestId });
  }
  const admin = createAdminClient();
  const contexto = await carregarContextoParaLigar(admin, orgId, leadId, new Date());
  if (!contexto.negocio) return fail("not_found", traduzir("Negócio não encontrado.", authz.user.idioma), 404, { requestId });
  const decisao = decidirSePodeLigar(contexto.fatos);
  const horarioMarcado = await proximoHorarioMarcado(admin, orgId, contexto.fatos.contato?.id ?? null);

  const { data: ligacoes, error } = await admin
    .from("voice_calls")
    .select("id, status, started_at, ended_at, metadata")
    .eq("organization_id", orgId)
    .eq("lead_id", leadId)
    .eq("provider", "sip")
    .eq("handled_by", "ai")
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) return fail("internal_error", error.message, 500, { requestId });

  const daIa = ((ligacoes ?? []) as Array<{ id: string; status: string; started_at: string; ended_at: string | null; metadata: unknown }>)
    .map((l) => ({ ...l, meta: lerMetadadoDaLigacaoIa(l.metadata) }))
    .filter((l) => l.meta !== null);
  const aberta = daIa.find((l) => l.status !== "ended");
  const ultima = daIa.find((l) => l.status === "ended");

  return ok(
    {
      disponivel: Boolean(contexto.fatos.agenteDeVozId && contexto.fatos.troncoEndpoint),
      pode: decisao.ok,
      motivo: decisao.ok ? null : decisao.motivo,
      mensagem: decisao.ok ? null : traduzir(MENSAGEM_DE_NAO_LIGAR[decisao.motivo], authz.user.idioma),
      tem_horario_marcado: horarioMarcado !== null,
      na_fila: aberta
        ? { id: aberta.id, status: aberta.status, motivo: aberta.meta!.motivo, agendada_para: aberta.started_at }
        : null,
      ultima: ultima
        ? {
            id: ultima.id,
            motivo: ultima.meta!.motivo,
            resultado: ultima.meta!.resultado,
            resumo: ultima.meta!.resumo,
            motivo_da_recusa: ultima.meta!.motivo_da_recusa,
            terminou_em: ultima.ended_at,
          }
        : null,
    },
    { requestId },
  );
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "voice_calls" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id: leadId } = await ctx.params;
  if (!z.string().uuid().safeParse(leadId).success) return fail("validation_failed", t("Negócio inválido."), 422, { requestId });
  if (!(await negocioVisivelNaSessao(authz.org.orgId, leadId))) {
    return fail("not_found", t("Negócio não encontrado."), 404, { requestId });
  }

  const parsed = pedidoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten() as unknown as Record<string, unknown>,
    });
  }

  const admin = createAdminClient();
  // O horário marcado vem do corpo: só vale se for da organização da sessão e
  // do mesmo contato do negócio.
  if (parsed.data.appointment_id) {
    const { data: negocio } = await admin
      .from("crm_leads")
      .select("contact_id")
      .eq("organization_id", authz.org.orgId)
      .eq("id", leadId)
      .maybeSingle();
    const { data: compromisso } = await admin
      .from("calendar_appointments")
      .select("contact_id")
      .eq("organization_id", authz.org.orgId)
      .eq("id", parsed.data.appointment_id)
      .maybeSingle();
    const contatoDoNegocio = (negocio as { contact_id?: string | null } | null)?.contact_id ?? null;
    if (!compromisso || (compromisso as { contact_id?: string | null }).contact_id !== contatoDoNegocio) {
      return fail("validation_failed", t("Esse horário não é do contato deste negócio."), 422, { requestId });
    }
  }

  // Confirmar sem dizer qual horário: vale o próximo horário marcado do contato.
  let appointmentId = parsed.data.appointment_id ?? null;
  if (parsed.data.motivo === "confirmar_agenda" && !appointmentId) {
    const { data: negocio } = await admin
      .from("crm_leads")
      .select("contact_id")
      .eq("organization_id", authz.org.orgId)
      .eq("id", leadId)
      .maybeSingle();
    const contatoId = (negocio as { contact_id?: string | null } | null)?.contact_id ?? null;
    appointmentId = await proximoHorarioMarcado(admin, authz.org.orgId, contatoId);
    if (!appointmentId) {
      return fail("ligacao_recusada", t("Este contato não tem horário marcado para confirmar."), 422, {
        requestId,
        details: { motivo: "sem_horario_marcado" },
      });
    }
  }

  const r = await pedirLigacaoDaIa(admin, {
    organizationId: authz.org.orgId,
    leadId,
    motivo: parsed.data.motivo,
    appointmentId,
    observacao: parsed.data.observacao ?? null,
    pedidaPor: { tipo: "usuario", id: authz.user.id },
    agora: new Date(),
  });
  if (!r.ok) {
    return fail(r.motivo === "falha" ? "internal_error" : "ligacao_recusada", t(r.mensagem), r.motivo === "falha" ? 500 : 422, {
      requestId,
      details: { motivo: r.motivo },
    });
  }

  if (!r.jaEstavaNaFila) {
    void audit({
      action: "voice.ai_call_requested",
      actorUserId: authz.user.id,
      organizationId: authz.org.orgId,
      resourceType: "voice_calls",
      resourceId: r.ligacaoId,
      requestId,
      metadata: { lead_id: leadId, motivo: parsed.data.motivo, agendada_para: r.agendadaPara },
    });
  }

  return ok(
    { ligacao_id: r.ligacaoId, agendada_para: r.agendadaPara, ja_estava_na_fila: r.jaEstavaNaFila },
    { requestId, status: r.jaEstavaNaFila ? 200 : 201 },
  );
}
