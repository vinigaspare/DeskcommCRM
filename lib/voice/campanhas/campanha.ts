/**
 * NAUTILUS (6.6, parte 2): criar, iniciar, pausar e ler uma campanha de
 * ligação da IA.
 *
 * O público é uma foto tirada na criação: os negócios abertos de um funil (e,
 * se escolhida, de uma etapa), ou os negócios abertos de quem tem uma etiqueta.
 * Negócio que entrar depois não entra na campanha. A IA só liga para quem já é
 * negócio da empresa, e cada ligação ainda passa pela regra de quem pode
 * receber ligação na hora de discar.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { janelaSchema } from "@/lib/voice/ligacao-ia/config";

import { importarLista, linhaDaListaSchema } from "./lista";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export const LIMITE_DO_PUBLICO = 2000;

export const publicoSchema = z
  .object({
    pipeline_id: z.string().uuid().optional(),
    stage_id: z.string().uuid().optional(),
    etiqueta: z.string().trim().min(1).max(80).optional(),
  })
  .refine((p) => Boolean(p.pipeline_id) || Boolean(p.etiqueta), { message: "escolha um funil ou uma etiqueta" })
  .refine((p) => !p.stage_id || Boolean(p.pipeline_id), { message: "a etapa precisa do funil" });

export const novaCampanhaSchema = z.object({
  nome: z.string().trim().min(1).max(120),
  motivo: z.enum(["validar_numero", "qualificar", "retomar", "cobrar", "pesquisa_nps"]),
  /** O recado da equipe para a IA em cada ligação: o que pode oferecer, o que não pode dizer. */
  instrucoes: z.string().trim().max(1000).optional(),
  publico: publicoSchema,
  simultaneas: z.number().int().min(1).max(10).default(1),
  tentativas_max: z.number().int().min(1).max(5).default(3),
  intervalo_minutos: z.number().int().min(15).max(2880).default(120),
  /** Minutos até tentar de novo, por resultado. Vazio: não atendeu e falhou, depois do intervalo. */
  repeticao: z.record(z.string(), z.number().int().min(5).max(10080)).optional(),
  /** Horário da campanha, dentro do horário da empresa. */
  janela: janelaSchema.nullable().optional(),
  /** Lista colada da planilha: vira contatos e negócios no funil do público, com a etiqueta da campanha. */
  lista: z.array(linhaDaListaSchema).max(LIMITE_DO_PUBLICO).optional(),
});
export type NovaCampanha = z.infer<typeof novaCampanhaSchema>;

export async function negociosDoPublico(admin: Admin, orgId: string, publico: z.infer<typeof publicoSchema>) {
  let consulta = admin
    .from("crm_leads")
    .select("id, contact_id")
    .eq("organization_id", orgId)
    .eq("status", "open")
    .not("contact_id", "is", null);
  if (publico.pipeline_id) consulta = consulta.eq("pipeline_id", publico.pipeline_id);
  if (publico.stage_id) consulta = consulta.eq("stage_id", publico.stage_id);
  if (publico.etiqueta) {
    const { data: comEtiqueta } = await admin
      .from("contacts")
      .select("id")
      .eq("organization_id", orgId)
      .contains("tags", [publico.etiqueta])
      .limit(LIMITE_DO_PUBLICO);
    const ids = ((comEtiqueta ?? []) as Array<{ id: string }>).map((c) => c.id);
    if (ids.length === 0) return [];
    consulta = consulta.in("contact_id", ids);
  }
  const { data, error } = await consulta.order("created_at", { ascending: true }).limit(LIMITE_DO_PUBLICO);
  if (error) throw new Error(`público da campanha: ${error.message}`);
  return (data ?? []) as Array<{ id: string; contact_id: string }>;
}

export async function criarCampanha(admin: Admin, p: { orgId: string; userId: string; dados: NovaCampanha; agora: Date }) {
  let publico = p.dados.publico;
  let daLista: { importados: number; ignorados: number } | null = null;
  if (p.dados.lista && p.dados.lista.length > 0) {
    if (!publico.pipeline_id) throw new Error("a lista precisa de um funil");
    const etiqueta = `campanha ${p.dados.nome.slice(0, 40)} ${p.agora.toISOString().slice(0, 10)}`;
    daLista = await importarLista(admin, { orgId: p.orgId, pipelineId: publico.pipeline_id, etiqueta, linhas: p.dados.lista });
    publico = { pipeline_id: publico.pipeline_id, etiqueta };
  }
  const negocios = await negociosDoPublico(admin, p.orgId, publico);
  const { data, error } = await admin
    .from("voice_call_campaigns")
    .insert({
      organization_id: p.orgId,
      nome: p.dados.nome,
      motivo: p.dados.motivo,
      publico,
      simultaneas: p.dados.simultaneas,
      tentativas_max: p.dados.tentativas_max,
      intervalo_minutos: p.dados.intervalo_minutos,
      repeticao: p.dados.repeticao ?? { nao_atendeu: p.dados.intervalo_minutos, falhou: p.dados.intervalo_minutos },
      janela: p.dados.janela ?? null,
      instrucoes: p.dados.instrucoes || null,
      criada_por: p.userId,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`criar campanha: ${error?.message ?? "sem id"}`);
  const id = (data as { id: string }).id;
  if (negocios.length > 0) {
    const { error: erroDosContatos } = await admin.from("voice_call_campaign_contacts").insert(
      negocios.map((n) => ({
        organization_id: p.orgId,
        campanha_id: id,
        lead_id: n.id,
        contact_id: n.contact_id,
        proxima_em: p.agora.toISOString(),
      })),
    );
    if (erroDosContatos) throw new Error(`contatos da campanha: ${erroDosContatos.message}`);
  }
  await audit({
    action: "voice_campaign.created",
    actorUserId: p.userId,
    organizationId: p.orgId,
    resourceType: "voice_call_campaigns",
    resourceId: id,
    metadata: { motivo: p.dados.motivo, contatos: negocios.length, simultaneas: p.dados.simultaneas, da_lista: daLista },
  });
  return { id, contatos: negocios.length, ignorados: daLista?.ignorados ?? 0 };
}

/** Rascunho ou pausada → rodando; rodando → pausada. Concluída não muda. */
export async function mudarSituacao(admin: Admin, p: { orgId: string; userId: string; id: string; para: "rodando" | "pausada"; agora: Date }) {
  const de = p.para === "rodando" ? ["rascunho", "pausada"] : ["rodando"];
  const { data } = await admin
    .from("voice_call_campaigns")
    .update({
      situacao: p.para,
      atualizada_em: p.agora.toISOString(),
      ...(p.para === "rodando" ? { iniciada_em: p.agora.toISOString() } : {}),
    })
    .eq("organization_id", p.orgId)
    .eq("id", p.id)
    .in("situacao", de)
    .select("id")
    .maybeSingle();
  if (!data) return false;
  await audit({
    action: p.para === "rodando" ? "voice_campaign.started" : "voice_campaign.paused",
    actorUserId: p.userId,
    organizationId: p.orgId,
    resourceType: "voice_call_campaigns",
    resourceId: p.id,
  });
  return true;
}

export interface RelatorioDaCampanha {
  /** Média da nota da conversa dada pela IA, nas ligações que tiveram nota. */
  notaMedia: number | null;
  /** A pesquisa de satisfação: NPS (promotores menos detratores, em pontos), média e quantas responderam. */
  nps: ResumoDoNps | null;
  total: number;
  porSituacao: Record<string, number>;
  porResultado: Record<string, number>;
}

export interface ResumoDoNps {
  nps: number;
  media: number;
  respostas: number;
}

/**
 * O NPS das notas de 0 a 10: % de promotores (9 e 10) menos % de detratores (0 a
 * 6), arredondado. Sem resposta, nulo.
 */
export function resumoDoNps(notas: readonly number[]): ResumoDoNps | null {
  const validas = notas.filter((n) => Number.isInteger(n) && n >= 0 && n <= 10);
  if (validas.length === 0) return null;
  const promotores = validas.filter((n) => n >= 9).length;
  const detratores = validas.filter((n) => n <= 6).length;
  return {
    nps: Math.round(((promotores - detratores) / validas.length) * 100),
    media: Math.round((validas.reduce((a, b) => a + b, 0) / validas.length) * 10) / 10,
    respostas: validas.length,
  };
}

/** Contagens da rodada: por situação do contato e por resultado da ligação. */
export async function relatorioDaCampanha(admin: Admin, orgId: string, id: string): Promise<RelatorioDaCampanha> {
  const { data } = await admin
    .from("voice_call_campaign_contacts")
    .select("contact_id, situacao, resultado, ultima_ligacao_id")
    .eq("organization_id", orgId)
    .eq("campanha_id", id)
    .limit(LIMITE_DO_PUBLICO);
  const r: RelatorioDaCampanha = { notaMedia: null, nps: null, total: 0, porSituacao: {}, porResultado: {} };
  const linhas = (data ?? []) as Array<{ contact_id: string | null; situacao: string; resultado: string | null; ultima_ligacao_id: string | null }>;
  const ids = linhas.map((l) => l.ultima_ligacao_id).filter((x): x is string => Boolean(x));
  if (ids.length > 0) {
    const { data: ligacoes } = await admin.from("voice_calls").select("metadata").eq("organization_id", orgId).in("id", ids);
    const notas = ((ligacoes ?? []) as Array<{ metadata: { elevenlabs?: { avaliacao?: { nota?: unknown } } } | null }>)
      .map((l) => l.metadata?.elevenlabs?.avaliacao?.nota)
      .filter((n): n is number => typeof n === "number");
    if (notas.length > 0) r.notaMedia = Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10;

    // A nota da pesquisa mora no contato (`custom_fields.nps`, gravada na conclusão
    // da ligação) e só conta a que veio de uma ligação desta campanha.
    const contatos = [...new Set(linhas.filter((l) => l.resultado === "nps_respondido").map((l) => l.contact_id).filter((x): x is string => Boolean(x)))];
    if (contatos.length > 0) {
      const daCampanha = new Set(ids);
      const { data: cs } = await admin.from("contacts").select("custom_fields").eq("organization_id", orgId).in("id", contatos);
      const notasNps = ((cs ?? []) as Array<{ custom_fields: { nps?: { nota?: unknown; voice_call_id?: unknown } } | null }>)
        .map((c) => c.custom_fields?.nps)
        .filter((n) => typeof n?.voice_call_id === "string" && daCampanha.has(n.voice_call_id))
        .map((n) => n?.nota)
        .filter((n): n is number => typeof n === "number");
      r.nps = resumoDoNps(notasNps);
    }
  }
  for (const l of linhas) {
    r.total += 1;
    r.porSituacao[l.situacao] = (r.porSituacao[l.situacao] ?? 0) + 1;
    if (l.resultado) r.porResultado[l.resultado] = (r.porResultado[l.resultado] ?? 0) + 1;
  }
  return r;
}
