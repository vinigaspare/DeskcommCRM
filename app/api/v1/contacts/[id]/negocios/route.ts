/**
 * GET /api/v1/contacts/[id]/negocios — TODOS os negócios do cliente, para a
 * ficha única da interface nova (Nautilus).
 *
 * O `crm-summary` corta em 3 porque mora na coluna estreita do Inbox; a ficha
 * existe para mostrar o cliente inteiro. Leitura com a sessão de quem pede
 * (RLS decide o que cada um enxerga, como no `compras`), funil arquivado fora.
 *
 * Entram também os negócios em que esta pessoa aparece como número ADICIONAL
 * (`crm_lead_links` relacionado, fatia 2a da #3669), marcados `relacionado`,
 * para a ficha do segundo número não dizer "sem negócios" de um cliente ativo.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { ALVO_DE_CONTATO, VINCULO_DE_CONTATO } from "@/app/api/v1/leads/[id]/contatos-relacionados/route";
import { ok, fail } from "@/lib/api/wrappers";
import { recusaDeCadastroDeMfaDaSessao } from "@/lib/auth/cadastro-de-mfa-na-sessao";
import type { NegocioDaFicha } from "@/lib/nautilus/ficha";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const NEGOCIO_COLS =
  "id, title, status, value_cents, currency, updated_at, stage_changed_at, last_activity_at, closed_at, crm_pipelines!inner(name, is_archived), crm_stages!crm_leads_stage_id_fkey(name)";

const LIMITE = 30;

interface LinhaDoNegocio {
  id: string;
  title: string;
  status: string;
  value_cents: number | null;
  currency: string | null;
  updated_at: string;
  stage_changed_at: string | null;
  last_activity_at: string | null;
  closed_at: string | null;
  crm_pipelines: { name: string } | null;
  crm_stages: { name: string } | null;
}

function paraFicha(linha: LinhaDoNegocio, relacionado: boolean): NegocioDaFicha {
  return {
    id: linha.id,
    title: linha.title,
    status: linha.status,
    value_cents: linha.value_cents,
    currency: linha.currency,
    updated_at: linha.updated_at,
    stage_changed_at: linha.stage_changed_at,
    last_activity_at: linha.last_activity_at,
    closed_at: linha.closed_at,
    funil: linha.crm_pipelines?.name ?? "",
    etapa: linha.crm_stages?.name ?? "",
    relacionado,
  };
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = randomUUID();
  const { id: contactId } = await ctx.params;

  const supabase = await createClient();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    return fail("unauthenticated", "Auth required.", 401, { requestId });
  }
  // A política de cadastro de MFA vale aqui como em `requireRole`.
  const recusaDoCadastro = await recusaDeCadastroDeMfaDaSessao(requestId);
  if (recusaDoCadastro) return recusaDoCadastro;

  const { data: contactScope, error: scopeError } = await supabase
    .from("contacts")
    .select("organization_id")
    .eq("id", contactId)
    .maybeSingle();
  if (scopeError) return fail("internal_error", scopeError.message, 500, { requestId });
  if (!contactScope) return fail("not_found", "Contato não encontrado.", 404, { requestId });
  const orgId = contactScope.organization_id;

  const [proprios, vinculos] = await Promise.all([
    supabase
      .from("crm_leads")
      .select(NEGOCIO_COLS)
      .eq("contact_id", contactId)
      .eq("organization_id", orgId)
      .eq("crm_pipelines.is_archived", false)
      .order("updated_at", { ascending: false })
      .limit(LIMITE),
    supabase
      .from("crm_lead_links")
      .select("lead_id")
      .eq("organization_id", orgId)
      .eq("target_kind", ALVO_DE_CONTATO)
      .eq("link_kind", VINCULO_DE_CONTATO)
      .eq("target_id", contactId),
  ]);
  if (proprios.error) return fail("internal_error", proprios.error.message, 500, { requestId });
  if (vinculos.error) return fail("internal_error", vinculos.error.message, 500, { requestId });

  const idsProprios = new Set((proprios.data ?? []).map((l) => l.id as string));
  const idsRelacionados = (vinculos.data ?? [])
    .map((v: { lead_id?: string }) => v.lead_id)
    .filter((v): v is string => typeof v === "string" && !idsProprios.has(v));

  let relacionados: LinhaDoNegocio[] = [];
  if (idsRelacionados.length > 0) {
    const { data, error } = await supabase
      .from("crm_leads")
      .select(NEGOCIO_COLS)
      .eq("organization_id", orgId)
      .eq("crm_pipelines.is_archived", false)
      .in("id", idsRelacionados)
      .order("updated_at", { ascending: false })
      .limit(LIMITE);
    if (error) return fail("internal_error", error.message, 500, { requestId });
    relacionados = (data ?? []) as unknown as LinhaDoNegocio[];
  }

  const negocios = [
    ...((proprios.data ?? []) as unknown as LinhaDoNegocio[]).map((l) => paraFicha(l, false)),
    ...relacionados.map((l) => paraFicha(l, true)),
  ];
  return ok({ negocios }, { requestId });
}
