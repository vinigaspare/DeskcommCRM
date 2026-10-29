/**
 * NAUTILUS: A FONTE "CENTRAL DE AJUDA" DA BASE DE CONHECIMENTO.
 *
 * Uma por organização, sem agente (`agent_id` nulo), como a do catálogo: o
 * material é da empresa, e cada agente decide se consulta marcando a fonte nos
 * materiais dele. Nasce no primeiro artigo salvo e é reindexada inteira a cada
 * mudança: a indexação publica uma versão nova que substitui a anterior, então
 * ela sempre leva TODOS os publicados (`workers/rag-indexer.ts`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const TIPO_DA_FONTE = "central_de_ajuda";

export async function garantirFonteDaCentral(admin: SupabaseClient, organizationId: string): Promise<string | null> {
  const { data: existente } = await admin
    .from("ai_knowledge_sources")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("source_type", TIPO_DA_FONTE)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  if (existente) return (existente as { id: string }).id;

  const { data: criada, error } = await admin
    .from("ai_knowledge_sources")
    .insert({
      organization_id: organizationId,
      agent_id: null,
      source_type: TIPO_DA_FONTE,
      name: "Central de ajuda",
      status: "ready",
      is_active: true,
      ingested_at: new Date().toISOString(),
      source_metadata: { criada_automaticamente: true, origem: "central_de_ajuda" },
    })
    .select("id")
    .single();
  if (error || !criada) return null;
  return (criada as { id: string }).id;
}

/** Pede ao indexador para refazer a fonte com os artigos publicados de agora. */
export async function pedirReindexacaoDaCentral(
  admin: SupabaseClient,
  organizationId: string,
  motivo: string,
): Promise<void> {
  const fonteId = await garantirFonteDaCentral(admin, organizationId);
  if (!fonteId) return;
  // Sem artigo publicado, o indexador pula a fonte vazia e a versão ANTIGA
  // continuaria ativa: a IA seguiria citando o artigo que acabou de sair do ar.
  // Tirar a versão ativa é o que a esvazia de fato (a busca só lê a ativa).
  const { count } = await admin
    .from("help_articles")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("publicado", true);
  if ((count ?? 0) === 0) {
    await admin
      .from("ai_knowledge_sources")
      .update({ active_kb_version_id: null, chunks_count: 0 })
      .eq("organization_id", organizationId)
      .eq("id", fonteId);
    return;
  }
  await admin.rpc("emit_event" as never, {
    p_event_type: "knowledge_source.updated",
    p_entity_kind: "ai_knowledge_source",
    p_entity_id: fonteId,
    p_payload: {
      knowledge_source_id: fonteId,
      agent_id: null,
      source_type: TIPO_DA_FONTE,
      triggered_by: motivo,
    },
    p_organization_id: organizationId,
  } as never);
}
