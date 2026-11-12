/**
 * GET  /api/v1/leads/[id]/ligar — o estado do botão "Ligar" da ficha.
 * POST /api/v1/leads/[id]/ligar — a pessoa liga para o contato do negócio (agent+).
 *
 * Fase 2 do plano de paridade com a 3C, no modo clique para ligar: a ligação
 * sai pela linha da própria pessoa na API4COM (`lib/voice/api4com/ligacao-humana.ts`).
 * O telefone nunca vem do navegador: é o do contato do negócio, lido no servidor.
 *
 * O GET devolve a linha da pessoa (conectada ou não), se a régua deixa ligar,
 * a ligação aberta e as últimas feitas por gente neste negócio, com o resultado
 * que quem ligou marcou.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { roleAtLeast } from "@/lib/auth/types";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  decidirSePessoaPodeLigar,
  lerLigacaoHumana,
  ligarPelaLinha,
  MENSAGEM_DA_RECUSA,
  RECUSAS_DA_API4COM,
} from "@/lib/voice/api4com/ligacao-humana";
import { resumoDaLinha } from "@/lib/voice/api4com/linha";
import { carregarContextoParaLigar, MENSAGEM_DE_NAO_LIGAR, type MotivoDeNaoLigar } from "@/lib/voice/ligacao-ia/pode-ligar";

export const dynamic = "force-dynamic";

const leadIdSchema = z.string().uuid();

/** A chave de serviço ignora a RLS: quem responde se a pessoa vê o negócio é a policy de `crm_leads`. */
async function negocioVisivelNaSessao(organizationId: string, leadId: string): Promise<boolean> {
  const sessao = await createClient();
  const { data, error } = await sessao.from("crm_leads").select("id").eq("organization_id", organizationId).eq("id", leadId).maybeSingle();
  return !error && data !== null;
}

function mensagemDoMotivo(motivo: string): string {
  if (motivo in MENSAGEM_DA_RECUSA) return MENSAGEM_DA_RECUSA[motivo as keyof typeof MENSAGEM_DA_RECUSA];
  if (motivo === "sem_negocio") return "Negócio não encontrado.";
  return MENSAGEM_DE_NAO_LIGAR[motivo as MotivoDeNaoLigar] ?? "Não deu para ligar agora.";
}

interface LinhaDeLigacao {
  id: string;
  status: string;
  end_reason: string | null;
  owner_user_id: string | null;
  started_at: string;
  answered_at: string | null;
  ended_at: string | null;
  duration_ms: number | null;
  metadata: unknown;
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "voice_calls" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id: leadId } = await ctx.params;
  if (!leadIdSchema.safeParse(leadId).success) return fail("validation_failed", t("Negócio inválido."), 422, { requestId });
  const orgId = authz.org.orgId;
  if (!(await negocioVisivelNaSessao(orgId, leadId))) return fail("not_found", t("Negócio não encontrado."), 404, { requestId });

  const admin = createAdminClient();
  const [linha, { count: linhasNaEmpresa }, contexto, { data: ligacoes, error }] = await Promise.all([
    resumoDaLinha(admin, orgId, authz.user.id),
    admin.from("voice_user_lines").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
    carregarContextoParaLigar(admin, orgId, leadId, new Date()),
    admin
      .from("voice_calls")
      .select("id, status, end_reason, owner_user_id, started_at, answered_at, ended_at, duration_ms, metadata")
      .eq("organization_id", orgId)
      .eq("lead_id", leadId)
      .eq("provider", "sip")
      .eq("handled_by", "human")
      .order("created_at", { ascending: false })
      .limit(5),
  ]);
  if (error) return fail("internal_error", error.message, 500, { requestId });
  const decisao = decidirSePessoaPodeLigar(contexto.fatos);
  const lista = (ligacoes ?? []) as LinhaDeLigacao[];
  const aberta = lista.find((l) => l.status !== "ended" && l.owner_user_id === authz.user.id);

  return ok(
    {
      linha,
      // Sem linha nenhuma na empresa, o botão não aparece: quem não usa a
      // API4COM não ganha um botão que só manda conectar. A porta é o Perfil.
      empresa_usa_linhas: (linhasNaEmpresa ?? 0) > 0,
      pode: decisao.ok,
      motivo: decisao.ok ? null : decisao.motivo,
      mensagem: decisao.ok ? null : t(MENSAGEM_DE_NAO_LIGAR[decisao.motivo]),
      em_andamento: aberta ? { id: aberta.id, status: aberta.status, iniciada_em: aberta.started_at, atendida_em: aberta.answered_at } : null,
      ultimas: lista
        .filter((l) => l.status === "ended")
        .map((l) => {
          const m = lerLigacaoHumana(l.metadata);
          return {
            id: l.id,
            minha: l.owner_user_id === authz.user.id,
            iniciada_em: l.started_at,
            terminou_em: l.ended_at,
            atendeu: l.answered_at != null,
            duracao_s: l.duration_ms != null ? Math.round(l.duration_ms / 1000) : null,
            recusa: m?.recusa ?? null,
            sem_retorno: m?.sem_retorno === true,
            resultado: m?.resultado ?? null,
            anotacao: m?.anotacao ?? null,
            pode_registrar: l.owner_user_id === authz.user.id || roleAtLeast(authz.org.role, "manager"),
          };
        }),
    },
    { requestId },
  );
}

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "voice_calls" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id: leadId } = await ctx.params;
  if (!leadIdSchema.safeParse(leadId).success) return fail("validation_failed", t("Negócio inválido."), 422, { requestId });
  if (!(await negocioVisivelNaSessao(authz.org.orgId, leadId))) return fail("not_found", t("Negócio não encontrado."), 404, { requestId });

  const r = await ligarPelaLinha({
    admin: createAdminClient(),
    orgId: authz.org.orgId,
    userId: authz.user.id,
    leadId,
    gateway: env.API4COM_GATEWAY,
  });
  if (!r.ok) {
    const daApi4com = (RECUSAS_DA_API4COM as readonly string[]).includes(r.motivo);
    const status = r.motivo === "em_ligacao" ? 409 : daApi4com && r.motivo === "indisponivel" ? 503 : 422;
    return fail("ligacao_recusada", t(mensagemDoMotivo(r.motivo)), status, {
      requestId,
      details: { motivo: r.motivo, ...(r.ligacaoId ? { ligacao_id: r.ligacaoId } : {}) },
    });
  }
  return ok({ ligacao_id: r.ligacaoId, sem_resposta: r.semResposta }, { requestId, status: 201 });
}
