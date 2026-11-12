/**
 * NAUTILUS (6.6, Fase 1 do plano de paridade com a 3C): a lista da campanha
 * vinda de uma planilha.
 *
 * Cada linha (nome e telefone) vira contato e negócio aberto na primeira etapa
 * do funil escolhido, marcados com a etiqueta da campanha. Telefone que já é
 * contato não duplica: ganha a etiqueta e, se ainda não tem negócio aberto no
 * funil, um negócio. Linha sem telefone válido fica de fora e é contada.
 * A IA só liga para quem é negócio; a regra de quem pode receber ligação
 * (bloqueio, recusa, lista de exclusão) continua valendo na hora de discar.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { encontrarContatoPorTelefone } from "@/lib/channels/contato-por-telefone";

import { telefoneDaLinha } from "./lista-colada";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export const linhaDaListaSchema = z.object({
  nome: z.string().trim().max(120).default(""),
  telefone: z.string().trim().max(40),
});
type LinhaDaLista = z.infer<typeof linhaDaListaSchema>;

export async function importarLista(
  admin: Admin,
  p: { orgId: string; pipelineId: string; etiqueta: string; linhas: LinhaDaLista[] },
): Promise<{ importados: number; ignorados: number }> {
  const { data: etapas } = await admin
    .from("crm_stages")
    .select("id, position, is_won, is_lost")
    .eq("organization_id", p.orgId)
    .eq("pipeline_id", p.pipelineId)
    .order("position", { ascending: true });
  const entrada = ((etapas ?? []) as Array<{ id: string; is_won: boolean; is_lost: boolean }>).find((e) => !e.is_won && !e.is_lost);
  if (!entrada) throw new Error("o funil não tem etapa de entrada");

  let importados = 0;
  let ignorados = 0;
  const vistos = new Set<string>();
  for (const linha of p.linhas) {
    const telefone = telefoneDaLinha(linha.telefone);
    if (!telefone || vistos.has(telefone)) {
      ignorados += 1;
      continue;
    }
    vistos.add(telefone);

    let contatoId: string;
    const existente = await encontrarContatoPorTelefone(admin, p.orgId, telefone);
    if (existente) {
      contatoId = existente.id;
      const { data: c } = await admin.from("contacts").select("tags").eq("organization_id", p.orgId).eq("id", contatoId).maybeSingle();
      const tags = (c as { tags?: string[] | null } | null)?.tags ?? [];
      if (!tags.includes(p.etiqueta)) {
        await admin.from("contacts").update({ tags: [...tags, p.etiqueta] }).eq("organization_id", p.orgId).eq("id", contatoId);
      }
    } else {
      const { data: novo, error } = await admin
        .from("contacts")
        .insert({
          organization_id: p.orgId,
          display_name: linha.nome || null,
          phone_number: telefone,
          tags: [p.etiqueta],
          source: "campanha_de_ligacao",
        })
        .select("id")
        .single();
      if (error || !novo) {
        ignorados += 1;
        continue;
      }
      contatoId = (novo as { id: string }).id;
    }

    const { data: aberto } = await admin
      .from("crm_leads")
      .select("id")
      .eq("organization_id", p.orgId)
      .eq("pipeline_id", p.pipelineId)
      .eq("contact_id", contatoId)
      .eq("status", "open")
      .limit(1)
      .maybeSingle();
    if (!aberto) {
      const { error } = await admin.from("crm_leads").insert({
        organization_id: p.orgId,
        pipeline_id: p.pipelineId,
        stage_id: entrada.id,
        title: linha.nome || telefone,
        contact_id: contatoId,
      });
      if (error) {
        ignorados += 1;
        continue;
      }
    }
    importados += 1;
  }
  return { importados, ignorados };
}
